#!/usr/bin/env bash
set -euo pipefail

# Provision a Proxmox VM for overnight codebase repair
#
# Run this ON the Proxmox host:
#   scp infra/provision-vm.sh infra/cloud-init-userdata.yml root@proxmox:/tmp/
#   ssh root@proxmox bash /tmp/provision-vm.sh
#
# Prerequisites:
#   - Debian 13 (trixie) cloud image downloaded to Proxmox storage
#   - cloud-init-userdata.yml in same directory as this script

# --- Configuration ---
VMID="${VMID:-900}"
VM_NAME="${VM_NAME:-overnight-repair}"
MEMORY="${MEMORY:-8192}"          # 8GB — agents are memory-hungry
CORES="${CORES:-4}"               # 4 cores — parallel agents
DISK_SIZE="${DISK_SIZE:-40G}"     # 40GB — repo + node_modules + go cache
STORAGE="${STORAGE:-local-lvm}"   # Proxmox storage pool
BRIDGE="${BRIDGE:-vmbr0}"         # Network bridge
CLOUD_IMAGE="${CLOUD_IMAGE:-/var/lib/vz/template/iso/debian-13-generic-amd64.qcow2}"
USERDATA="${USERDATA:-/tmp/cloud-init-userdata.yml}"
SSH_PUBKEY_FILE="${SSH_PUBKEY_FILE:-/root/.ssh/id_ed25519.pub}"

echo "=== Provisioning VM: $VM_NAME (VMID: $VMID) ==="

# --- Step 1: Check prerequisites ---
if [ ! -f "$CLOUD_IMAGE" ]; then
    echo "Cloud image not found at: $CLOUD_IMAGE"
    echo ""
    echo "Download Debian 13 cloud image:"
    echo "  wget -O $CLOUD_IMAGE https://cloud.debian.org/images/cloud/trixie/daily/latest/debian-13-generic-amd64.qcow2"
    exit 1
fi

if [ ! -f "$USERDATA" ]; then
    echo "cloud-init userdata not found at: $USERDATA"
    exit 1
fi

# --- Step 2: Inject SSH key into cloud-init ---
if [ -f "$SSH_PUBKEY_FILE" ]; then
    PUBKEY=$(cat "$SSH_PUBKEY_FILE")
    echo "Injecting SSH pubkey from $SSH_PUBKEY_FILE"
    sed -i "s|ssh-ed25519 CHANGEME_PUT_YOUR_PUBKEY_HERE|$PUBKEY|" "$USERDATA"
else
    echo "WARNING: No SSH pubkey found at $SSH_PUBKEY_FILE"
    echo "         You'll need to log in via console with imsmith:changeme"
fi

# --- Step 3: Destroy existing VM if present ---
if qm status "$VMID" &>/dev/null; then
    echo "VM $VMID already exists. Destroying..."
    qm stop "$VMID" --skiplock 2>/dev/null || true
    sleep 2
    qm destroy "$VMID" --purge
fi

# --- Step 4: Create VM ---
echo "Creating VM..."
qm create "$VMID" \
    --name "$VM_NAME" \
    --memory "$MEMORY" \
    --cores "$CORES" \
    --cpu cputype=host \
    --ostype l26 \
    --net0 "virtio,bridge=$BRIDGE" \
    --agent enabled=1 \
    --serial0 socket \
    --vga qxl \
    --machine q35 \
    --bios ovmf \
    --efidisk0 "${STORAGE}:1,format=raw,efitype=4m,pre-enrolled-keys=0"

# --- Step 5: Import disk from cloud image ---
echo "Importing cloud image..."
qm importdisk "$VMID" "$CLOUD_IMAGE" "$STORAGE"

# --- Step 6: Attach and configure disk ---
echo "Configuring storage..."
qm set "$VMID" \
    --scsihw virtio-scsi-single \
    --scsi0 "${STORAGE}:vm-${VMID}-disk-1,discard=on,ssd=1" \
    --boot order=scsi0

# --- Step 7: Resize disk ---
echo "Resizing disk to $DISK_SIZE..."
qm resize "$VMID" scsi0 "$DISK_SIZE"

# --- Step 8: Configure cloud-init ---
echo "Configuring cloud-init..."
qm set "$VMID" \
    --ide2 "${STORAGE}:cloudinit" \
    --cicustom "user=local:snippets/overnight-repair-userdata.yml" \
    --ipconfig0 ip=dhcp

# Copy userdata to snippets directory
SNIPPETS_DIR="/var/lib/vz/snippets"
mkdir -p "$SNIPPETS_DIR"
cp "$USERDATA" "${SNIPPETS_DIR}/overnight-repair-userdata.yml"

# --- Step 9: Start VM ---
echo "Starting VM..."
qm start "$VMID"

echo ""
echo "=== VM Provisioned ==="
echo ""
echo "  VMID:    $VMID"
echo "  Name:    $VM_NAME"
echo "  Memory:  $MEMORY MB"
echo "  Cores:   $CORES"
echo "  Disk:    $DISK_SIZE"
echo ""
echo "Cloud-init is running. Give it 3-5 minutes to install the toolchain."
echo ""
echo "Monitor progress:"
echo "  qm guest exec $VMID -- tail -f /var/log/cloud-init-output.log"
echo ""
echo "Get IP address:"
echo "  qm guest cmd $VMID network-get-interfaces | jq -r '.[] | select(.name != \"lo\") | .\"ip-addresses\"[] | select(.\"ip-address-type\" == \"ipv4\") | .\"ip-address\"'"
echo ""
echo "SSH in:"
echo "  ssh imsmith@<ip>"
echo ""
echo "Or use Proxmox console (user: imsmith, pass: changeme — CHANGE THIS)"
echo ""
