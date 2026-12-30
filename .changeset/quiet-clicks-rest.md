---
'@opencupid/frontend': patch
---

Stop sending the `interaction-message` Umami event when the message button on a profile is clicked; message sends are already tracked by the `*-message-sent` events
