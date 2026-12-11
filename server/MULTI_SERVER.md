# Multi-Server High Availability (3 Ubuntu Compute Servers)

Both interactive books (`/tutorials` and `/ssc`) automatically support up to **3 independent Ubuntu compute servers** with **primary-first failover** and **mid-session disconnect recovery**:

| Priority | Role | Public Cloudflare Hostname | Default Label |
|---|---|---|---|
| 1 | Primary (existing) | `https://kernels.mitchell.science` | `JLP` |
| 2 | Fallback 1 | `https://kernels2.mitchell.science` | `Server 2` |
| 3 | Fallback 2 | `https://kernels3.mitchell.science` | `Server 3` |

> **Why separate hostnames?**
> Each student's live Jupyter session holds state (an ephemeral Docker container + persistent WebSocket). Giving each Ubuntu server its own Cloudflare Tunnel hostname provides free, zero-config session affinity with no Cloudflare Load Balancer subscription required.

---

## How Automatic Failover Works

1. **Initial activation (Primary-first):**
   - When a student clicks **Activate Live Editable Julia/Python Cells**, the browser probes `/health` on all 3 servers **in parallel** (3 s timeout).
   - It picks the highest-priority healthy server with available slots: **JLP → Server 2 → Server 3**.
   - If JLP is offline, unreachable, or at `max_sessions` capacity, the student seamlessly launches on `Server 2` (or `Server 3`) and sees `Julia Ready · Server 2` in the toolbar.
   - If a server passes `/health` but fails mid-spawn, the browser automatically retries the next healthy fallback server.
2. **Mid-session disconnect recovery:**
   - While a student's tab is active, a lightweight heartbeat checks `/health` on their active server every 30 s (and immediately if the kernel reports a disconnect).
   - After 2 consecutive failures, the browser probes the remaining servers and displays a **`Switch to Server 2`** button in the toolbar.
   - Clicking **Switch to Server 2** saves all live CodeMirror code edits in `sessionStorage`, retires the dead session, reloads cleanly onto the healthy fallback server, and restores every edited cell automatically.

---

## Deploying Ubuntu Server 2 (`kernels2.mitchell.science`) & Server 3 (`kernels3.mitchell.science`)

Each secondary Ubuntu server runs the exact same isolated stack as JLP — it never touches any existing JupyterHub, ports, or research containers on that machine.

### Step 1: Create a Cloudflare Tunnel Public Hostname (2 minutes)

In **Cloudflare Zero Trust → Networks → Tunnels**:

- **Option A (Recommended — zero host edits, bundled `cloudflared` sidecar):**
  1. Click **Create a tunnel** → name it e.g. `mitchell-tutorials-server2`.
  2. Copy the **Tunnel Token**.
  3. Add a **Public Hostname**:
     - Subdomain: `kernels2` (or `kernels3` on Server 3)
     - Domain: `mitchell.science`
     - Service Type: `HTTP`
     - URL: `spawner:8787`
- **Option B (Existing host `cloudflared` tunnel on that Ubuntu server):**
  1. Add a Public Hostname `kernels2.mitchell.science` → `http://127.0.0.1:8787` to the existing tunnel.
  2. Leave `CLOUDFLARE_TUNNEL_TOKEN` blank in Step 2.

### Step 2: Run the One-Command Setup Script on Server 2 (and Server 3)

SSH into Ubuntu Server 2 and run:

```bash
git clone https://github.com/SiFTW/interactivetutorials.git /opt/interactivetutorials
cd /opt/interactivetutorials
sudo bash server/setup-node.sh \
  --name "Server 2" \
  --hostname kernels2.mitchell.science \
  --tunnel-token "<PASTE_SERVER2_TUNNEL_TOKEN>"
```

*(On Server 3, repeat with `--name "Server 3" --hostname kernels3.mitchell.science --tunnel-token "<PASTE_SERVER3_TUNNEL_TOKEN>"`. You can also name them after your machines — e.g. `--name "Riker"` — and the toolbar will automatically display that name!)*

What `setup-node.sh` does automatically:
1. Writes `server/.env` with `SERVER_NAME`, `PUBLIC_BASE_URL`, `CLOUDFLARE_TUNNEL_TOKEN`, and classroom-safe caps (`2g` RAM, `2` CPUs, `MAX_CONCURRENT_SESSIONS=20`, `MAX_SESSIONS_PER_IP=30`).
2. Pulls the pre-built, CI-verified kernel image from GHCR (`ghcr.io/siftw/interactivetutorials/julia-tutorial-kernel:latest`) in ~20–30 seconds — or automatically builds locally if the GHCR package is not public yet.
3. Starts `mitchell-tutorial-spawner` (and `mitchell-tutorial-cloudflared` if a tunnel token was supplied).
4. Installs the pull-only `systemd` auto-update timer (`mitchell-tutorials-updater.timer`) configured in `IMAGE_SYNC_MODE=auto` so every time you merge a PR to `main`, Servers 2 & 3 automatically pull the verified update within ~2 minutes!

### Optional (Recommended): Make the GHCR Kernel Package Public Once

After JLP's GitHub Actions workflow pushes `ghcr.io/siftw/interactivetutorials/julia-tutorial-kernel` on `main`, visit:
**GitHub → `SiFTW/interactivetutorials` → Packages → `julia-tutorial-kernel` → Package settings → Change visibility → Public**.

Once public, Servers 2 and 3 can `docker pull` JLP's already-compiled & verified Julia/Python image with zero tokens and zero 12-minute local Julia compilations! (If you leave it private, `IMAGE_SYNC_MODE=auto` still works seamlessly by falling back to local `docker build` + notebook verification.)

---

## Verifying & Testing Failover

1. **Verify all 3 `/health` endpoints:**
   ```bash
   curl -s https://kernels.mitchell.science/health | jq '{server_name, status, available_slots, kernel_git_sha}'
   curl -s https://kernels2.mitchell.science/health | jq '{server_name, status, available_slots, kernel_git_sha}'
   curl -s https://kernels3.mitchell.science/health | jq '{server_name, status, available_slots, kernel_git_sha}'
   ```
2. **Test a specific fallback server directly in your browser (without stopping JLP):**
   Open any tutorial page with `?kernel_server=server2` (or `?kernel_server=server3`), e.g.:
   `https://mitchell.science/tutorials/tutorial-1/01-running-the-toy-model.html?kernel_server=server2`
   and click **Activate Live Editable Julia Cells** — the toolbar should show `Julia Ready · Server 2`.
3. **Test live automatic failover when JLP goes offline:**
   Briefly stop JLP's spawner (`docker stop mitchell-tutorial-spawner` on JLP), refresh a tutorial page, and click **Activate** — within ~3 seconds it automatically connects to **Server 2**! Start JLP back up with `docker start mitchell-tutorial-spawner`.
