# Record Page Background for Salesforce

A free Lightning web component that replaces the background of a Lightning record page with a solid color, an image (animated GIFs animate) or a Matrix-style code rain. Admins change the background from the record page itself with an **Edit background** button; everyone else sees the saved background.

![Account record page with the Matrix code rain background](docs/images/hero-matrix.jpg)

Step-by-step guide with more screenshots: [docs.uzdavines.ai/salesforce/lwc/record-page-background](https://docs.uzdavines.ai/salesforce/lwc/record-page-background)

## Install

Pick one of the three options. All three install the same components.

| Option | Best for | How |
| --- | --- | --- |
| **1. Install link** (unmanaged package) | Admins, no tools needed | [Install in production or Developer Edition](https://login.salesforce.com/packaging/installPackage.apexp?p0=04tbm0000017ecr) · [Install in a sandbox](https://test.salesforce.com/packaging/installPackage.apexp?p0=04tbm0000017ecr) |
| **2. ZIP with Workbench** | Admins who prefer a deployment they can inspect | Download [record-page-background.zip](https://github.com/bobbyuzda1/salesforce-record-page-background/releases/latest/download/record-page-background.zip) and deploy it with Workbench |
| **3. Salesforce CLI** | Developers | Deploy the ZIP or this repository's source |

### Option 1: install link

1. Click the production or sandbox link above and sign in to the org where you want the component.
2. Choose **Install for Admins Only** (recommended; you grant access with permission sets afterward) and click **Install**.
3. When the page says **Installation Complete!**, click **Done**. The package appears in Setup > Installed Packages as **Record Page Background**.

![Package install page](docs/images/install-page.jpg)

### Option 2: ZIP with Workbench

1. Download [record-page-background.zip](https://github.com/bobbyuzda1/salesforce-record-page-background/releases/latest/download/record-page-background.zip). Do not unzip it.
2. Sign in at [workbench.developerforce.com](https://workbench.developerforce.com) with the target org (choose Production or Sandbox at sign-in).
3. Open **Migration > Deploy**, choose the ZIP file, and set:
   - **Rollback On Error**: checked
   - **Single Package**: unchecked (the ZIP holds one folder)
   - **Test Level**: `RunSpecifiedTests`, **Run Tests**: `PageBackgroundControllerTest`
4. Click **Next**, then **Deploy**. The results page shows the deployed components and 10 passing tests.

### Option 3: Salesforce CLI

Install the package:

```bash
sf package install --package 04tbm0000017ecrAAA --target-org <alias> --security-type AdminsOnly --wait 10
```

Or deploy the ZIP (add `--dry-run` first to validate without saving):

```bash
sf project deploy start --metadata-dir record-page-background.zip --target-org <alias> \
  --test-level RunSpecifiedTests --tests PageBackgroundControllerTest
```

Or deploy from a clone of this repository:

```bash
sf project deploy start --manifest manifest/package.xml --target-org <alias> \
  --test-level RunSpecifiedTests --tests PageBackgroundControllerTest
```

## After installing

1. **Assign permission sets** (Setup > Permission Sets > Manage Assignments):
   - **Page Background Admin** to everyone who should change backgrounds, including yourself. It shows the Edit background button.
   - **Page Background Viewer** to users who are not System Administrators, so their pages load the saved background. Without it they see the Lightning App Builder defaults.
2. **Add the component to a record page.** Open a record, click the gear icon > **Edit Page**. Search the Components panel for `background`, then drag **Record Page Background** onto the page (the top of the sidebar works well). The component shows only the Edit background button; the background fills the whole page.

   ![Adding the component in Lightning App Builder](docs/images/appbuilder-add-component.jpg)

3. **Save and activate.** Click **Save**, then **Activate**. For Accounts, Contacts, Opportunities and other objects that have a system default page in the standard apps, use **App Default** (or **App, Record Type, and Profile**) and assign the page to each app; an **Org Default** assignment alone does not show in those apps. Choose the **Desktop** form factor, because the component runs on desktop only.

## Edit the background from the record page

Open a record that uses the page and click **Edit background**. Every change previews on the page right away. **Save** applies it to every record page of that object that uses the component; **Cancel** restores the saved look.

| Effect | What you can set |
| --- | --- |
| **Color** | Ten preset swatches, or any color with the color picker or a hex value such as `#0176D3` |
| **Image** | Drag an image onto the drop area or click **Upload Files** (PNG, JPG, GIF or WebP, up to 2 MB), or type an address such as `/resource/MyBackground`. The background color shows around the image. |
| **Matrix** | Background color, rain color, speed (5 to 60 frames per second) and opacity (10 to 100 percent) |

![Color effect](docs/images/panel-color.jpg)

![Image effect with an uploaded GIF](docs/images/panel-image.jpg)

![Matrix effect settings](docs/images/panel-matrix.jpg)

Users without the Page Background Admin permission do not see the button. They see the saved background.

## Lightning App Builder properties

These are the defaults used until someone saves from the Edit background panel. Saved settings override them for every page of that object.

| Property | Default | Notes |
| --- | --- | --- |
| Background effect | Color | Color, Image or Matrix |
| Background color (hex) | `#0B0F0C` | Also shown behind images and the Matrix rain |
| Image URL | blank | `/resource/Name` or an `https://` address (external hosts need a Trusted URL with `img-src` in Setup) |
| Matrix rain color (hex) | `#00FF41` | |
| Matrix speed (frames per second) | 20 | 5 to 60; lower values use less CPU |
| Matrix opacity (%) | 100 | 10 to 100 |

## What is included

| Metadata type | Name | Purpose |
| --- | --- | --- |
| Lightning component | `recordPageBackground` (label Record Page Background) | The component |
| Apex class | `PageBackgroundController` | Reads and saves settings and stores uploaded images |
| Apex class | `PageBackgroundControllerTest` | 10 tests, 96 percent line coverage |
| Custom setting (list) | `Page_Background_Setting__c` | Saved settings, one row per object |
| Custom permission | `Page_Background_Admin` | Shows the Edit background button and allows saving and uploading |
| Permission set | `Page_Background_Admin` | The custom permission plus Apex class access |
| Permission set | `Page_Background_Viewer` | Apex class access only |

The package adds new components only. It does not change existing pages, profiles or data.

## Requirements

- Lightning Experience in a desktop browser.
- An edition with Apex and Lightning App Builder (Developer, Enterprise, Unlimited, Performance, and their sandboxes).
- API version 64.0 (Summer '25) or later.
- Image uploads need Setup > Content Deliveries and Public Links turned on. It is on by default in new orgs.

## Limitations

- **Internal Salesforce class names.** The component makes parts of the Lightning page shell transparent by their CSS class names. Those names are not a supported API, so a Salesforce release can change them. If that happens the background effect disappears and the record page keeps working.
- **Uploaded images get a public link.** Each upload is saved as a File with a Content Delivery link so every user of the page can load it. Anyone who has that link can view the image. Do not upload anything confidential.
- **2 MB upload limit**, because the image passes through an Apex call. For larger images upload a static resource and type its address.
- **Desktop only.** The Salesforce mobile app uses a different page shell.
- Tested in Chrome with standard and console navigation in a Developer Edition org and in new scratch orgs. Dark mode was not tested.
- Images uploaded and then discarded with Cancel stay in Files. Delete them from the Files tab if needed.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| No Edit background button | Assign the **Page Background Admin** permission set, then reload the page. |
| The page did not change after activation | Check the activation: in the standard apps, assign the page as **App Default** for each app, Desktop form factor. |
| Other users see the default background, not the saved one | Assign **Page Background Viewer** (or Page Background Admin) to them. |
| "This package can't be installed" or "Package Not Found" | Use the link for the right org type (login for production and Developer Edition, test for sandboxes). |
| Install or deploy fails because a component already exists | The org already has a component with the same name, for example from an earlier ZIP deploy. Deploy the ZIP over it instead of using the package. |
| Upload error about permissions or public links | Turn on Setup > Content Deliveries and Public Links, or type an image address instead. |
| Image from another website does not show | Add the site in Setup > Trusted URLs with the `img-src` directive, or upload the image. |

## Updating

Unmanaged packages cannot be upgraded in place. To move to a newer version, deploy the newer ZIP (Option 2 or 3) over the installed components; saved settings in the custom setting are kept.

## Uninstall

1. Remove **Record Page Background** from every Lightning page that uses it (Lightning App Builder, then Save).
2. If you used the install link: Setup > Installed Packages > Record Page Background > **Uninstall**.
   If you deployed the ZIP: delete the components listed above in Setup (the Lightning component first), or run a destructive deploy.
3. Uploaded images stay in Files. Delete them from the Files tab if you no longer need them.

## Build the ZIP yourself

```bash
scripts/build-zip.sh        # writes dist/record-page-background.zip
```

## License

[MIT](LICENSE). Provided as is, without warranty.
