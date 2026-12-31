# qxeventweb
Web client for Quick Event

## Automatic printing of receipts

Receipts of the cards read out in the current stage can be printed automatically in Master and Replica DB mode,
switch it on in `Organize / Cards` in the browser of the computer with the receipt printer.
It is switched off by each page reload, switching it on prints a test receipt.
The browser has to be started with `--kiosk-printing` to print without the print dialog, in its own profile:

```sh
# Windows, Chrome or Edge
"C:\Program Files\Google\Chrome\Application\chrome.exe" --kiosk-printing --user-data-dir="%LOCALAPPDATA%\qx-print" "https://<host>/event/<id>"
# Linux
chromium --kiosk-printing --user-data-dir="$HOME/.qx-print" "https://<host>/event/<id>"
```

- Everything printed in this window goes to the same printer, print the results from another browser window.
- The paper is cut by the printer driver, set it to cut after each job (document).
- More computers can print at the same time, each with its own printer, the receipts are divided among them.
- The printed cards are marked in `cards.printerConnectionId` as in QuickEvent, `Print new receipts` in the menu of the Cards tab prints the other ones.
- QuickEvent can print the receipts too in Replica DB mode, switch its automatic printing off to print all of them in browsers.
  Its older versions do not check the marks, they would print each receipt once more.
