# Personal Whop test

The server selects one verified Inguardy account using a private marker for the SHA-256 digest of its user ID. The operator checks the match before activation. No account identifiers, credentials or sessions belong in the release files. The same server-side check routes /premium and rejects new live checkout requests from this account while the marker exists. Previously issued Whop links are outside this control. Close any open live checkout tabs.

This release uses a separate preview database, an isolated build, PostgreSQL and Sandbox SQLite backups and a temporary loopback service during the main restart. The release scripts depend on private server-side artifacts. The nine source file checksums are in files.sha256. No Prisma migration is required.

## End the test

After the owner says testing has finished, run this once as root on the Inguardy server.

```sh
bash /opt/tradivix/whop-personal-20261215-r1/finish.sh
```

The script archives the marker under the protected release directory. The next full reload of /premium restores the existing checkout. Verify the marker is absent, the live catalog is available, and production Whop is still active. Leave Sandbox webhooks and storage intact for delayed test events. No build, restart or Whop setting change is required.
