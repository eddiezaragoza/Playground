# Record Page Background -- dev notes and future ideas

## Provenance
- Author: Bobby Uzdavines (MIT license, see LICENSE). Not our code. Credit him if we extend or ship it.
- Upstream: https://github.com/bobbyuzda1/salesforce-record-page-background (snapshot of commit `36b47ae`, v1.0.0, 2026-12-17)
- Docs: https://docs.uzdavines.ai/salesforce/lwc/record-page-background
- Installed in Eddie's Developer Edition org on 2026-12-17 as package `04tbm0000017ecrAAA` (Record Page Background 1.0.0.1, no namespace).
- This folder is a source snapshot for future development. Changing these files does NOT change the installed package.

## How it works today
- The LWC `recordPageBackground` sits on a Lightning record page and repaints the page background (Color / Image / Matrix rain).
- Settings are saved per OBJECT in the list custom setting `Page_Background_Setting__c` (Name = object API name).
- `PageBackgroundController` runs `without sharing` so every user can read the settings. Writes are gated by the
  `Page_Background_Admin` custom permission.
- Uploaded images are stored as a ContentVersion plus a PUBLIC ContentDistribution link (anyone with the URL can view the image).

## Idea 1 -- Per-user opt-in (Matrix experience toggle)
- Add a checkbox on User, e.g. `Enable_Matrix_Experience__c`.
- On the Lightning page, give the component **Component Visibility** filter `User > Enable_Matrix_Experience__c = true`.
  No code change is needed: App Builder can filter on the running user's fields.
- Optional code version: let the component read the running user's preference (via `@salesforce/user/Id` + `getRecord`),
  or store per-user settings (a hierarchy custom setting keyed to the user, instead of the current list setting keyed to the object).

## Idea 2 -- Real work use case: visual alerts through conditional visibility
Use the background as an at-a-glance signal and show it only when the record needs attention. Put one or more instances
on the page, each with its own Component Visibility filter and color:
- **Case SLA expiring / breached**: e.g. a red pulse when an Entitlement Milestone is near its target date
  (it may need a formula or checkbox field such as `SLA_At_Risk__c`, because visibility filters can't reach related milestone records directly).
- **Escalated cases**: `Case.IsEscalated = true` -> red/amber background.
- **Hot leads**: `Lead.Rating = Hot` -> warm color or Matrix effect.
- **Deals about to close**: `Opportunity.CloseDate` within N days and open -> green (via a formula checkbox like `Closing_Soon__c`).
- **Deals at risk of being lost**: past close date, stalled stage, or a forecast category flag -> red.

### Code changes needed for Idea 2
- Settings are currently stored per object, so the panel-saved settings override the App Builder properties on EVERY page
  of that object. For condition-driven colors, each instance has to use its OWN properties.
  Add an App Builder property such as `ignoreSavedSettings` (Boolean), or key the setting by object + instance name.
- Several instances on one page would fight over the background. Add a priority property, or have only the first visible instance paint.
- Respect accessibility: offer a subtle mode (border/tint instead of a full-page color) and keep text contrast readable.

## To develop
- `sf project deploy start --manifest manifest/package.xml --target-org <alias> --test-level RunSpecifiedTests --tests PageBackgroundControllerTest`
- Deploying this source over the installed package in an org would conflict with the package's components.
  Use a different org/scratch org, or uninstall the package first.
