# Security

## Reporting a vulnerability

Please do not open a public issue. Use **Report a vulnerability** in the Security tab of this repository, and say how to reproduce
it. There is no release yet: fixes go to the `main` branch, the only
version supported.

## What is protected, and what is not

A new device needs the invitation the DM shows and the DM's approval. Its messages are encrypted and authenticated
([Noise](https://noiseprotocol.org) IK), and the table checks every command against the permissions. A pack for the players reaches
their devices whole, entries marked for the DM included.

### The program on the DM's PC

- The table listens on one address of the local network, and it is not made to be reached from the internet.
- **The players' page is served over plain HTTP.** Whoever can alter the traffic of the network can alter the page before it
  starts, and then nothing above holds. Use a network you trust.
- **Campaigns and backups are not encrypted** on the DM's PC. Only their keys are, through the operating system. Whoever
  has a backup can read the campaign and restore it as a table of their own, but not pass for yours: on another PC it gets new keys,
  and no device of the old table is admitted.

### The service on a server

- **HTTPS is the job of what stands before it**, a proxy or a tunnel. Whatever ends the encryption there can read what passes.
- **Whoever runs the service is trusted with everything:** campaigns are not encrypted on its disk, and they can change the page the
  players are sent. The campaigns' keys are sealed with a service key kept apart from the data; the backups of the whole service are encrypted to a public key,
  the one a DM downloads of a campaign is not.
- **A DM signs in by email, with no password**, so whoever reads that mailbox gets the account. A player may tie an account to their
  character too: a new device signed in to it is then admitted without asking the DM, who can turn that off.
- **Campaigns are kept apart against faults, not against attacks.** Each runs in a process of its own, but all as the same user: a flaw
  that lets an uploaded pack or backup run code would reach every campaign and the service key. Invite only DMs you trust.
- A session ends after 90 days without use, and after a year in any case. Sessions can be seen and closed from the account.
