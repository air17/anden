# Backup and recovery

`make backup` pauses writes by stopping the running API gracefully, archives the selected project's **private state** and restarts the API if it was running. Expect brief downtime. The separate maintenance process does not own this volume. Use `MODE=prod` (default) for the production overlay and the same PROJECT/Compose project name as the running instance.

```sh
make MODE=prod backup BACKUP_DIR=/private/backups
# Recovery rehearsal: select an unused project, never a live state volume.
make MODE=prod PROJECT=anden-recovery restore ARCHIVE=/private/backups/<exact-file>
ANDEN_PORT=8790 make MODE=prod PROJECT=anden-recovery up
ANDEN_PORT=8790 make MODE=prod PROJECT=anden-recovery doctor
```

Use a private/encrypted destination, restrictive permissions and an encrypted offline copy. The gzip archive is **not encrypted** and includes private enrollment, usage, push endpoints/keys and operator credentials if configured. Never share it, publish it as an artifact or restore untrusted archives. Restore only with the API stopped and only into a new/empty volume; existing data is not overwritten. Confirm a successful restore before switching the public origin. Avoid running two copies with the same VAPID subscriptions/dispatch configuration; for a production rehearsal use an isolated network with outbound traffic disabled.

Catalogues and GTFS are regenerated; transient request markers are not backed up. Preserve your .env, domain/DNS, separate host proxy, Caddy data (certificates/account), and host scheduler configuration independently. No blanket prune or deletion of previous state is part of recovery. The reference host has different bind mounts: snapshot its private directory while its service is stopped, not with generic self-hosted Compose commands.

If the host lost power or the backup process was killed while writes were paused, verify the archive before trusting it and run `make up` followed by `make doctor` in the same project. Docker cannot infer that an explicitly stopped API was stopped only for backup.
