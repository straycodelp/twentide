# Security

## Reporting a vulnerability

Please do not open a public issue. Use **Report a vulnerability** in the Security tab of this repository, and say how to reproduce
it. Fixes go to the `main` branch.

## What is protected, and what is not

- The table listens on one address of the local network, and it is not made to be reached from the internet.
- A new device needs the code the DM shows and the DM's approval. Its messages are encrypted and authenticated
  ([Noise](https://noiseprotocol.org) IK), and the table checks every command against the permissions.
- **The players' page is served over plain HTTP.** Whoever can alter the traffic of the network can alter the page before it
  starts, and then nothing above holds. Use a network you trust.
- **Campaigns and backups are not encrypted** on the DM's PC. Only their keys are, through the operating system. Whoever
  has a backup can read the campaign and restore it as a table of their own, but not pass for yours: on another PC it gets new keys,
  and no device of the old table is admitted.
- A pack for the players reaches their devices whole, entries marked for the DM included.
