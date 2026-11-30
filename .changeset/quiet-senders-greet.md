---
'@opencupid/frontend': patch
'@opencupid/backend': patch
---

e2e stack seeds its own welcome-message sender instead of inheriting the dev ADMIN_PROFILE_ID, and the onboarding spec checks the welcome arrives (#1779)
