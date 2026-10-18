// SeniorHelper backend on Azure App Service, free tier (F1).
// Deploy: az deployment group create --resource-group <rg> --template-file infra/main.bicep
param location string = resourceGroup().location
param appName string = 'seniorhelper-api'
param dailyApiKey string = ''
param vaultEncryptionKey string = ''

resource plan 'Microsoft.Web/serverfarms@2023-12-01' = {
  name: '${appName}-plan'
  location: location
  sku: {
    name: 'F1'
    tier: 'Free'
  }
  kind: 'linux'
  properties: {
    reserved: true
  }
}

resource webApp 'Microsoft.Web/sites@2023-12-01' = {
  name: appName
  location: location
  kind: 'app,linux'
  properties: {
    serverFarmId: plan.id
    httpsOnly: true
    siteConfig: {
      linuxFxVersion: 'NODE|22-lts'
      appSettings: [
        {
          name: 'WEBSITE_NODE_DEFAULT_VERSION'
          value: '~22'
        }
        {
          name: 'DAILY_API_KEY'
          value: dailyApiKey
        }
        {
          name: 'VAULT_ENCRYPTION_KEY'
          value: vaultEncryptionKey
        }
      ]
    }
  }
}

output webAppUrl string = 'https://${webApp.properties.defaultHostName}'
