param(
  [Parameter(Mandatory)][string]$SubscriptionId,
  [Parameter(Mandatory)][string]$PublicKeyPath,
  [Parameter(Mandatory)][string]$OperatorIp,
  [Parameter(Mandatory)][ValidatePattern('^[a-z][a-z0-9-]{2,50}$')][string]$DnsLabel,
  [string]$Region = 'centralindia',
  [string]$ResourceGroup = 'rg-shared-draft-dev'
)
$ErrorActionPreference = 'Stop'
function Invoke-Azure {
  param([Parameter(ValueFromRemainingArguments)][string[]]$Arguments)
  & az @Arguments --subscription $SubscriptionId --only-show-errors
  if ($LASTEXITCODE -ne 0) { throw "Azure command failed: $($Arguments[0..1] -join ' ')" }
}
if (!(Test-Path -LiteralPath $PublicKeyPath -PathType Leaf)) { throw 'SSH public key not found' }
if ($OperatorIp -notmatch '^\d{1,3}(\.\d{1,3}){3}$') { throw 'Expected an operator IPv4 address' }
$account = Invoke-Azure account show --output json | ConvertFrom-Json
if ($account.id -ne $SubscriptionId) { throw 'Unexpected subscription context' }
$exists = Invoke-Azure group exists --name $ResourceGroup --output tsv
if ($exists -eq 'true') { throw 'Resource group already exists; inspect it rather than overwriting resources.' }

Invoke-Azure group create --name $ResourceGroup --location $Region --tags project=shared-draft purpose=learning --output none
Invoke-Azure network vnet create --resource-group $ResourceGroup --name draft-vnet --address-prefixes 10.42.0.0/16 --subnet-name app --subnet-prefixes 10.42.0.0/24 --output none
Invoke-Azure network nsg create --resource-group $ResourceGroup --name draft-nsg --output none
Invoke-Azure network nsg rule create --resource-group $ResourceGroup --nsg-name draft-nsg --name web --priority 100 --source-address-prefixes Internet --destination-port-ranges 80 443 --protocol Tcp --access Allow --output none
Invoke-Azure network nsg rule create --resource-group $ResourceGroup --nsg-name draft-nsg --name operator-ssh --priority 110 --source-address-prefixes "$OperatorIp/32" --destination-port-ranges 22 --protocol Tcp --access Allow --output none
Invoke-Azure network public-ip create --resource-group $ResourceGroup --name draft-ip --sku Standard --allocation-method Static --dns-name $DnsLabel --output none
Invoke-Azure network nic create --resource-group $ResourceGroup --name draft-nic --vnet-name draft-vnet --subnet app --network-security-group draft-nsg --public-ip-address draft-ip --output none
Invoke-Azure vm create --resource-group $ResourceGroup --name draft-vm --nics draft-nic --image Canonical:ubuntu-24_04-lts:server:latest --size Standard_B1s --storage-sku StandardSSD_LRS --os-disk-size-gb 30 --admin-username azureuser --ssh-key-values $PublicKeyPath --authentication-type ssh --security-type Standard --output none
Invoke-Azure network public-ip show --resource-group $ResourceGroup --name draft-ip --query '{ip:ipAddress,host:dnsSettings.fqdn}' --output json
