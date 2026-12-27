# Put this project on GitHub

## With the command line

1. On [github.com/new](https://github.com/new), create an empty repository named `applies-to-me`. Don't add a README, .gitignore or license, because the project has them.
2. In a terminal, open the `applies-to-me` folder and run these, with your own GitHub username:

```sh
git init -b main
git add .
git commit -m "Applies To Me 3.1.1"
git remote add origin https://github.com/YOUR-USERNAME/applies-to-me.git
git push -u origin main
```

## In the browser

1. Create the empty repository as above.
2. Click **uploading an existing file**.
3. Drag in everything **inside** the `applies-to-me` folder, so `manifest.json` ends up at the top level. Then click **Commit changes**.

macOS hides `.gitignore` in Finder. Press `Cmd+Shift+.` to show it.

## Finish the page

- Next to **About**, add the description "Chrome extension that shows which eligibility requirements apply to you" and the topics `chrome-extension`, `manifest-v3`, `javascript` and `privacy`.
- To offer a download, open **Releases**, create `v3.1.1` and attach a zip of the folder.
