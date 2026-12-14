# Static CTFd Theme Archive

GitHub Pages serves the existing theme, rendered from the Jinja templates in `templates/` and styled by the existing files in `static/`. The archive is read-only and does not require a running CTFd instance.

To rebuild the snapshot data and public handouts from a CTFd export ZIP:

```powershell
python archive\build_snapshot.py --export path\to\ctfd-export.zip
```

To render the site pages from the existing Jinja templates (requires Jinja2):

```powershell
python archive\build_site.py
```

The public snapshot omits hidden/banned teams and members, admin accounts, hidden challenges, flags, credentials, and activity telemetry. Original display names are preserved for the remaining visible teams and members. Only handouts attached to visible challenges are copied into `archive/downloads/`.

The scoreboard switches between teams and members. Team brackets and member audiences filter those standings and directories; challenge modules filter the jobs list. The archive has no logins, submissions, or live scoring.
