# Minimal Azure demo deployment

## Current deployment

- Demo: https://shared-draft-mnm-20261210.centralindia.cloudapp.azure.com
- Region: Central India.
- Dedicated resource group: `rg-shared-draft-dev`; VM: `draft-vm`.
- Single B1s instance, 30 GiB Standard SSD LRS disk, Standard public IP.
- HTTPS/browser collaboration verified on 2026-12-10.
- Acknowledged content verified again after an actual systemd service restart.
- Release 2 deployed to the same VM; all 6 live browser tests passed.
- Legacy links and new shared titles survived the update and service restart.
- Pre-update SQLite snapshot passed `PRAGMA integrity_check`.
- The VM is intentionally left running so the demo remains accessible.

The initial operator's SSH key is stored locally at
`$env:USERPROFILE\.ssh\shared-draft-dev-20261210`, with the Azure-verified server
host key in `$env:USERPROFILE\.ssh\shared-draft-known_hosts`. Neither private key
nor personal subscription/tenant IDs are in this repository. For this deployment:

```powershell
$hostName = 'shared-draft-mnm-20261210.centralindia.cloudapp.azure.com'
$key = "$env:USERPROFILE\.ssh\shared-draft-dev-20261210"
$knownHosts = "$env:USERPROFILE\.ssh\shared-draft-known_hosts"
ssh -i $key -o "UserKnownHostsFile=$knownHosts" -o StrictHostKeyChecking=yes "azureuser@$hostName"
```

SSH access is restricted to the operator IP at provisioning time. If that
address changes, update only the `operator-ssh` rule in `draft-nsg` using the
personal Azure portal; do not open SSH to the internet.

## Architecture and cost

One Ubuntu 24.04 Standard_B1s VM (1 vCPU / 1 GiB), 30 GiB Standard SSD LRS OS
disk, one Standard public IPv4 address, VNet/NIC/NSG. Caddy supplies automatic
Let's Encrypt HTTPS and proxies HTTP/WebSockets to Node on loopback.
SQLite lives on the persistent OS disk, outside application releases.

This is **not free infrastructure**. VM, disk, IP and bandwidth can consume
personal Azure learning credits. The total depends on region, currency,
subscription pricing and usage; check Azure Cost Management and the pricing
calculator rather than treating an estimate as a guaranteed bill. No corporate
subscription, managed database, paid monitoring, registry or autoscaling is used.
The deployment uses only the explicitly supplied personal subscription.

## Provision

Prerequisites: Azure CLI, Node 24, SSH, `tar`, personal Azure access, and a
project-specific SSH key kept outside the repository. Never paste private keys
or tokens into a command checked into Git.

Use an isolated Azure CLI directory, then log into the personal tenant:

```powershell
$env:AZURE_CONFIG_DIR = "$env:USERPROFILE\.azure-shared-draft"
az login --use-device-code
$subscription = '<personal-subscription-id>'
az account show --subscription $subscription
ssh-keygen -t ed25519 -f "$env:USERPROFILE\.ssh\shared-draft" -C shared-draft
$operatorIp = (Invoke-RestMethod 'https://api.ipify.org?format=json').ip
.\deploy\provision.ps1 -SubscriptionId $subscription `
  -PublicKeyPath "$env:USERPROFILE\.ssh\shared-draft.pub" `
  -OperatorIp $operatorIp -DnsLabel '<globally-unique-dns-label>'
```

The script refuses to reuse an existing resource group. If creation fails,
inspect the partially created project group before retrying or cleaning it up.
It does not silently select a bigger VM or a different subscription.
SSH is restricted to the supplied operator IPv4 address; only ports 80/443
are public. Port 3000 is not publicly exposed.

## Install a verified release

Build/test locally, package only runtime files, and upload:

```powershell
npm ci
npm run build
npm test
npx playwright install chromium
npm run test:e2e
tar -czf "$env:TEMP\shared-draft-release.tar.gz" dist src package.json package-lock.json
$hostName = '<dns-label>.<region>.cloudapp.azure.com'
$key = "$env:USERPROFILE\.ssh\shared-draft"
scp -i $key "$env:TEMP\shared-draft-release.tar.gz" "azureuser@${hostName}:release.tar.gz"
scp -i $key .\deploy\install.sh "azureuser@${hostName}:install.sh"
ssh -i $key "azureuser@$hostName" "sudo bash install.sh $hostName /home/azureuser/release.tar.gz"
```

Verify the server's SSH host key against Azure Run Command output before
accepting the first connection. Do not disable SSH host-key verification.
The installer checks the official Node archive SHA256, installs production
dependencies with scripts disabled, runs as an unprivileged user, and sets a
512 MiB service memory limit. It retains prior release directories for manual
rollback; the database is never overwritten by deployment.
When an existing database is present, the installer first takes an online SQLite
snapshot in `/var/backups/shared-draft/<UTC timestamp>.sqlite` (root-only directory,
file mode 0600). A snapshot failure stops deployment before switching the release.
No database migration is needed for Release 2 metadata.

## Verify the actual demo

1. Open HTTPS without certificate warnings; `/api/health` returns `{"status":"ok"}`.
2. Create and share into two browser contexts. Type in both and confirm equal text,
   remote cursors, and Saved.
3. Disconnect one context, edit both, reconnect, and confirm merged state.
4. Close/reopen a saved document and compare content.
5. Restart the **application service**, reopen and compare the acknowledged state:

```powershell
ssh -i $key "azureuser@$hostName" "sudo systemctl restart shared-draft"
```

The automated browser suite can also target the live host via `BASE_URL` once
configured. Do not use any real or sensitive content.

```powershell
$env:BASE_URL = "https://$hostName"
npm run test:e2e
node scripts/live-smoke.ts $env:BASE_URL
# Record the documentId printed above, restart, then check the same document.
ssh -i $key "azureuser@$hostName" "sudo systemctl restart shared-draft"
node scripts/live-smoke.ts $env:BASE_URL '<documentId>' 'Release 2 persistence'
Remove-Item Env:\BASE_URL
```

The final argument checks the title as well as the body. Omit it when verifying
a legacy smoke document without a stored title.

## Operate, update, and clean up

```powershell
ssh -i $key "azureuser@$hostName" "sudo systemctl status shared-draft caddy --no-pager"
ssh -i $key "azureuser@$hostName" "sudo journalctl -u shared-draft --no-pager -n 50"
```

Run one backend process only. Do not run PM2 cluster mode or mount this SQLite
database over a network filesystem. OS patching and recovery remain the
operator's responsibility. The project makes no backup/disk-loss guarantee.
Keep subscription spending limits enabled when available and monitor credits.

For updates, repeat the verified-release upload/install steps. The installer uses
SQLite's online backup API; do not copy a live database file directly. Stop the
service before copying the database for a manual backup. Deployment snapshots
share the VM's disk and are not an off-machine backup or disk-loss guarantee.
They have no automatic retention policy; inspect and remove only specific obsolete
snapshots as needed. To roll back application code,
point `/opt/shared-draft/current` to a known prior release and restart the
service; inspect schema compatibility first.

Stopping inside the OS is not Azure deallocation. Deallocation stops compute
charges but disk and public IP charges can continue. To remove *all project
resources*, inspect the dedicated group, copy out anything you need, and then
delete only that group from the personal subscription:

```powershell
az resource list --subscription $subscription --resource-group rg-shared-draft-dev --output table
# Destructive: permanently deletes the demo and its database.
az group delete --subscription $subscription --name rg-shared-draft-dev
```

Never delete a shared or corporate resource group. No automatic cleanup of
cloud resources is performed by tests.
