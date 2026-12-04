param([Parameter(Mandatory=$true)][string]$EncodedMessage)
# Fixed messages only; Windows/Focus Assist may suppress notifications.
try {
  $message = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($EncodedMessage))
  [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
  [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
  $template = [Windows.UI.Notifications.ToastTemplateType]::ToastText02
  $xml = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent($template)
  $texts = $xml.GetElementsByTagName('text')
  $texts.Item(0).AppendChild($xml.CreateTextNode('BLR — BOITIER LIVE REPLAY')) | Out-Null
  $texts.Item(1).AppendChild($xml.CreateTextNode($message)) | Out-Null
  $toast = [Windows.UI.Notifications.ToastNotification]::new($xml)
  [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('Microsoft.Windows.PowerShell').Show($toast)
} catch { exit 1 }
