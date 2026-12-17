# Dad Jokes for Salesforce

A Lightning Web Component that shows a random dad joke and a button for the next one. Drop it on a Home page,
App page, record page, utility bar, Experience Cloud site or screen flow.

Retrieved from the SCS production org on 2026-12-17 (API 68.0). This is the exact org copy, including all 254
joke records.

## What's in here

| Component | Type | What it does |
|---|---|---|
| `ezDadJokes` | LWC | **Recommended.** Reads jokes from the `Dad_Joke__mdt` custom metadata type through Apex. No external callouts. |
| `dadJokes` | LWC | The original (2023) version. Fetches a joke from `https://icanhazdadjoke.com` in the browser. Needs the CSP Trusted Site below. |
| `DadJokesController` | Apex | `getRandomDadJoke()`: picks a random `Dad_Joke__mdt` record. Used by `ezDadJokes`. |
| `RandomNumberGeneratorDadJokes` | Apex | Invocable "Generate Random Number" action for picking a joke number inside a Flow. |
| `DadJokesTest` | Apex test | Covers both classes. |
| `Dad_Joke__mdt` | Custom metadata type | One field, `Joke__c` (Text Area). Records are named `X1`...`X254`. |
| `Dad_Jokes_Button_Label` | Custom label | Button text: "Get Dad Joke". |
| `DadJokes` | CSP Trusted Site | Allows `icanhazdadjoke.com`. Only needed for the original `dadJokes` component. |

Both components have an optional **Override Joke** property in Lightning App Builder: set it and that joke shows
every time the page loads.

## Install

```bash
sf project deploy start -x manifest/package.xml -o <your-org-alias> --test-level RunSpecifiedTests --tests DadJokesTest
```

Then open Lightning App Builder, drag **EZ Dad Jokes** onto a page, and activate the page.

To add or remove jokes: Setup > Custom Metadata Types > Dad Joke > Manage Records.

The same joke list (cleaned up and de-duplicated) powers the dad joke button at the bottom of
[eddiezaragoza.com](https://eddiezaragoza.com).

If you enjoyed this and want to buy me a coffee, I'd appreciate the caffeine: https://www.buymeacoffee.com/eddiez63
