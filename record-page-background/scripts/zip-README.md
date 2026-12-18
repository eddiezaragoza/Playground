# Record Page Background for Salesforce (version {{VERSION}})

A Lightning web component that replaces the background of a Lightning record page with a solid color, an image (animated GIFs animate) or a Matrix-style code rain. Users with the Page Background Admin permission change it from the record page with an **Edit background** button.

- Source, install links and full instructions: https://github.com/bobbyuzda1/salesforce-record-page-background
- Guide with screenshots: https://docs.uzdavines.ai/salesforce/lwc/record-page-background

## What this ZIP contains

The `record-page-background` folder is in Metadata API format: `package.xml` plus the Lightning component `recordPageBackground`, the Apex classes `PageBackgroundController` and `PageBackgroundControllerTest`, the list custom setting `Page_Background_Setting__c`, the custom permission `Page_Background_Admin`, and the permission sets `Page_Background_Admin` and `Page_Background_Viewer`. It adds new components only.

## Deploy

**Workbench** (https://workbench.developerforce.com): Migration > Deploy, choose this ZIP as is (do not unzip it), check Rollback On Error, leave Single Package unchecked, set Test Level to RunSpecifiedTests with `PageBackgroundControllerTest`, then Next and Deploy.

**Salesforce CLI**:

```bash
sf project deploy start --metadata-dir record-page-background.zip --target-org <alias> \
  --test-level RunSpecifiedTests --tests PageBackgroundControllerTest
```

## After deploying

1. Assign the **Page Background Admin** permission set to everyone who should change backgrounds, and **Page Background Viewer** to other users who are not System Administrators.
2. Open a record, gear icon > **Edit Page**, drag **Record Page Background** onto the page, **Save**, then **Activate**. In the standard apps use **App Default** (Desktop) for each app.
3. On the record, click **Edit background**, choose Color, Image or Matrix, and **Save**.

## Notes

- Uploaded images are shared through a public Content Delivery link so every user of the page can load them. Do not upload anything confidential. Uploads are limited to 2 MB.
- The component depends on internal Lightning CSS class names, which a Salesforce release can change. If that happens the effect disappears and the page keeps working.

MIT License. Provided as is, without warranty.
