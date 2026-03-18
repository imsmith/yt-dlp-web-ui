#!/usr/bin/env bash
set -euo pipefail

# Overnight Repair Infrastructure Setup
# Clones the repo to a safe working space, sets up the integration branch,
# and prepares everything for the coordinator agent to run.

ORIGIN="/home/imsmith/github/yt-dlp-web-ui"
WORKSPACE="/home/imsmith/github/.overnight-repair/yt-dlp-web-ui"
TIMESTAMP=$(date -u +%Y%m%dT%H%M%SZ)
BASE_COMMIT="e0ebe9a"

echo "=== Overnight Repair Setup ==="
echo "Origin:    $ORIGIN"
echo "Workspace: $WORKSPACE"
echo "Base:      $BASE_COMMIT"
echo "Time:      $TIMESTAMP"
echo ""

# --- Step 1: Clean workspace ---
if [ -d "$WORKSPACE" ]; then
    echo "[1/6] Workspace exists. Archiving previous run..."
    mv "$WORKSPACE" "${WORKSPACE}-${TIMESTAMP}"
else
    echo "[1/6] No previous workspace."
fi

mkdir -p "$(dirname "$WORKSPACE")"

# --- Step 2: Clone repo (local clone, fast) ---
echo "[2/6] Cloning repo to workspace..."
git clone --no-hardlinks "$ORIGIN" "$WORKSPACE"
cd "$WORKSPACE"

# --- Step 3: Create integration branch ---
echo "[3/6] Creating integration branch from $BASE_COMMIT..."
git checkout -b integration "$BASE_COMMIT"

# --- Step 4: Ensure arch/docs is populated ---
echo "[4/6] Verifying arch/docs..."
if [ ! -d "arch/docs" ] || [ -z "$(ls -A arch/docs 2>/dev/null)" ]; then
    echo "  ERROR: arch/docs is empty or missing. Copy forensic analysis docs first."
    exit 1
fi
echo "  Found: $(ls arch/docs | tr '\n' ' ')"

# --- Step 5: Verify task-registry.md ---
echo "[5/6] Verifying task-registry.md..."
if [ ! -f "task-registry.md" ]; then
    echo "  ERROR: task-registry.md not found."
    exit 1
fi
TASK_COUNT=$(grep -c '^### TASK-' task-registry.md)
echo "  Found $TASK_COUNT tasks."

# --- Step 6: Ensure distrobox is ready ---
echo "[6/6] Checking distrobox yt-dlp-build..."
if ! distrobox list 2>/dev/null | grep -q 'yt-dlp-build'; then
    echo "  WARNING: distrobox yt-dlp-build not found. Build gates will fail."
    echo "  Create it with: distrobox create --name yt-dlp-build --image docker.io/library/golang:1.23-bookworm --yes"
else
    echo "  Found yt-dlp-build."
fi

echo ""
echo "=== Setup Complete ==="
echo ""
echo "Workspace ready at: $WORKSPACE"
echo "Integration branch: integration (from $BASE_COMMIT)"
echo "Tasks: $TASK_COUNT"
echo ""
echo "To start the coordinator, cd into the workspace and run claude:"
echo ""
echo "  cd $WORKSPACE"
echo "  claude --print-cost 'You are the coordinator agent. Read docs/superpowers/plans/2026-03-17-overnight-repair-orchestration.md for your instructions. Read task-registry.md for your task list. Begin the main loop.'"
echo ""
