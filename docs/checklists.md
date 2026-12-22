# Wardqueue: Checklists

A ticked item is in the code and covered by the automated tests or the review gates, or was done during the demo. An open item still needs a check by hand.

## Build quality
- [x] Backend calls check their input and return clear errors
- [x] An action can't run twice with the same key
- [x] Tests for the score, policies and status rules
- [ ] Final review of the permission scopes

## Security and trust
- [x] Nothing runs unless it is approved or auto-allowed
- [x] An agent's own user can't approve its high-risk requests
- [x] Audit events are only added, never changed
- [x] No external network access declared
- [x] Only admins and project admins can change policies or revoke agents

## QA on a fresh site
- [ ] Install from the link
- [ ] Connect Claude Code using only the Setup page
- [ ] Allow, approve, deny, expire and freeze all work
- [ ] When two people decide at once, the second sees that it was already decided
- [ ] Empty, loading and error states on every screen
- [ ] Light and dark themes
- [ ] Ward answers in Rovo Chat

## Devpost
- [x] Demo video made
- [ ] Video uploaded to YouTube
- [ ] Project submitted
