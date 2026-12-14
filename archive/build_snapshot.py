#!/usr/bin/env python3
"""Build a public static archive from a CTFd export without publishing private records."""

import argparse
import json
import re
import zipfile
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath


ROOT = Path(__file__).resolve().parents[1]
DOWNLOADS = ROOT / "archive" / "downloads"
DATA_FILE = ROOT / "archive" / "data.json"


def rows_from_zip(archive, table):
    member = f"db/{table}.json"
    try:
        raw = archive.read(member)
    except KeyError as exc:
        raise ValueError(f"Export is missing {member}") from exc
    if not raw.strip():
        return []
    document = json.loads(raw)
    return document.get("results", []) if isinstance(document, dict) else document


def parse_date(value):
    if value in (None, ""):
        return None
    try:
        return datetime.fromtimestamp(float(value), timezone.utc)
    except (TypeError, ValueError, OverflowError):
        pass
    if isinstance(value, str):
        try:
            parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError as exc:
            raise ValueError(f"Unsupported CTFd timestamp: {value!r}") from exc
        return parsed.replace(tzinfo=timezone.utc) if parsed.tzinfo is None else parsed.astimezone(timezone.utc)
    raise ValueError(f"Unsupported CTFd timestamp type: {type(value).__name__}")


def iso_date(value):
    return value.isoformat(timespec="seconds").replace("+00:00", "Z")


def safe_filename(value):
    name = PurePosixPath(value.replace("\\", "/")).name
    name = re.sub(r"[^A-Za-z0-9._-]+", "-", name).strip(".-")
    return name or "challenge-file"


def export_member(location):
    relative = str(location or "").lstrip("/")
    return relative if relative.startswith("uploads/") else f"uploads/{relative}"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--export", required=True, type=Path, help="Path to the CTFd export ZIP")
    args = parser.parse_args()
    if not args.export.is_file():
        parser.error(f"Export file not found: {args.export}")

    DOWNLOADS.mkdir(parents=True, exist_ok=True)
    public_downloads = set()
    with zipfile.ZipFile(args.export) as archive:
        config = {row["key"]: row.get("value") for row in rows_from_zip(archive, "config")}
        source_teams = rows_from_zip(archive, "teams")
        source_users = rows_from_zip(archive, "users")
        source_challenges = rows_from_zip(archive, "challenges")
        source_solves = rows_from_zip(archive, "solves")
        source_awards = rows_from_zip(archive, "awards")
        source_files = rows_from_zip(archive, "files")
        source_brackets = rows_from_zip(archive, "brackets")
        source_audiences = rows_from_zip(archive, "audiences")
        source_audience_members = rows_from_zip(archive, "audience_members")
        source_modules = rows_from_zip(archive, "modules")
        source_module_audience_access = rows_from_zip(archive, "module_audience_access")
        submissions = rows_from_zip(archive, "submissions")

        visible_teams = sorted(
            (row for row in source_teams if not row.get("hidden") and not row.get("banned")),
            key=lambda row: row["id"],
        )
        team_ids = {row["id"] for row in visible_teams}
        team_public_id = {row["id"]: index for index, row in enumerate(visible_teams, 1)}
        team_names = {
            row["id"]: row.get("name") or f"Archived crew {index:02d}"
            for index, row in enumerate(visible_teams, 1)
        }

        source_visible_users = sorted(
            (
                row for row in source_users
                if row.get("type") == "user"
                and not row.get("hidden")
                and not row.get("banned")
                and (row.get("team_id") is None or row.get("team_id") in team_ids)
            ),
            key=lambda row: row["id"],
        )
        user_names = {
            row["id"]: row.get("name") or f"Archived member {index:03d}"
            for index, row in enumerate(source_visible_users, 1)
        }
        user_public_id = {
            row["id"]: index for index, row in enumerate(source_visible_users, 1)
        }

        brackets_by_id = {
            row["id"]: row
            for row in source_brackets
            if row.get("type") == "teams"
        }
        audiences_by_id = {row["id"]: row for row in source_audiences}
        modules_by_id = {row["id"]: row for row in source_modules}
        module_audiences = defaultdict(set)
        for row in source_module_audience_access:
            if row.get("module_id") in modules_by_id and row.get("audience_id") in audiences_by_id:
                module_audiences[row["module_id"]].add(row["audience_id"])

        audience_ids_by_team = defaultdict(set)
        audience_ids_by_user = defaultdict(set)
        for row in source_audience_members:
            audience_id = row.get("audience_id")
            if audience_id not in audiences_by_id:
                continue
            if row.get("team_id") in team_ids:
                audience_ids_by_team[row["team_id"]].add(audience_id)
            if row.get("user_id") in user_public_id:
                audience_ids_by_user[row["user_id"]].add(audience_id)

        def audience_names(ids):
            return [
                audiences_by_id[audience_id]["name"]
                for audience_id in sorted(ids)
                if audiences_by_id[audience_id].get("name")
            ]

        visible_challenges = sorted(
            (row for row in source_challenges if row.get("state") == "visible"),
            key=lambda row: (row.get("position", 0), row["id"]),
        )
        challenge_ids = {row["id"] for row in visible_challenges}
        challenge_public_id = {row["id"]: index for index, row in enumerate(visible_challenges, 1)}
        challenge_by_id = {row["id"]: row for row in source_challenges}
        challenge_value = {row["id"]: row.get("value") or 0 for row in source_challenges}

        correct_submissions = [row for row in submissions if row.get("type") == "correct"]
        solve_key = lambda row: (row.get("challenge_id"), row.get("team_id"), row.get("user_id"))
        solve_counts = Counter(solve_key(row) for row in source_solves)
        submission_counts = Counter(solve_key(row) for row in correct_submissions)
        if solve_counts != submission_counts:
            raise ValueError("Correct submissions do not match the exported solve records.")

        freeze = parse_date(config.get("freeze")) if config.get("freeze") else None
        solve_dates = {}
        for row in correct_submissions:
            key = solve_key(row)
            date = parse_date(row.get("date"))
            if date is None:
                raise ValueError("A correct submission is missing its timestamp.")
            if freeze and date >= freeze:
                continue
            solve_dates[key] = date

        public_events = []
        team_scores = defaultdict(float)
        team_solve_counts = Counter()
        user_solve_counts = Counter()
        user_scores = Counter()
        team_last_date = {}
        team_last_id = defaultdict(int)
        teams_with_scoring_events = set()
        challenge_solves = Counter()
        solves_by_team = defaultdict(list)
        solves_by_user = defaultdict(list)

        for solve in source_solves:
            team_id = solve.get("team_id")
            challenge_id = solve.get("challenge_id")
            key = solve_key(solve)
            date = solve_dates.get(key)
            if team_id not in team_ids or date is None:
                continue
            team_solve_counts[team_id] += 1
            user_id = solve.get("user_id")
            value = challenge_value.get(challenge_id)
            if value is None:
                raise ValueError(f"Solve references missing challenge {challenge_id}.")
            if challenge_id in challenge_ids:
                challenge = challenge_by_id[challenge_id]
                solve_record = {
                    "id": solve.get("id"),
                    "date": iso_date(date),
                    "value": value,
                    "challenge": {
                        "id": challenge_public_id[challenge_id],
                        "name": challenge.get("name") or "Untitled job",
                        "category": challenge.get("category") or "Uncategorised",
                        "value": value,
                    },
                }
                solves_by_team[team_id].append(solve_record)
                if user_id in user_public_id:
                    solves_by_user[user_id].append(solve_record)
                    user_solve_counts[user_id] += 1
                    user_scores[user_id] += value
            if value != 0:
                teams_with_scoring_events.add(team_id)
                team_scores[team_id] += value
                team_last_id[team_id] = max(team_last_id[team_id], solve.get("id") or 0)
                team_last_date[team_id] = max(team_last_date.get(team_id, date), date)
            if challenge_id in challenge_ids:
                challenge_solves[challenge_id] += 1
                public_events.append({
                    "date": iso_date(date),
                    "teamId": team_public_id[team_id],
                    "memberId": user_public_id.get(user_id),
                    "challengeId": challenge_public_id[challenge_id],
                    "points": value,
                })

        for award in source_awards:
            team_id = award.get("team_id")
            if team_id not in team_ids or not award.get("value"):
                continue
            date = parse_date(award.get("date"))
            if date is None or (freeze and date >= freeze):
                continue
            teams_with_scoring_events.add(team_id)
            team_scores[team_id] += award["value"]
            team_last_id[team_id] = max(team_last_id[team_id], award.get("id") or 0)
            team_last_date[team_id] = max(team_last_date.get(team_id, date), date)

        public_team_members = defaultdict(list)
        public_members = []
        public_team_brackets = {
            team_id: source.get("bracket_id") if source.get("bracket_id") in brackets_by_id else None
            for team_id, source in ((row["id"], row) for row in visible_teams)
        }
        for user in source_visible_users:
            team_id = user.get("team_id")
            team_name = team_names.get(team_id, "")
            member_audiences = audience_ids_by_user[user["id"]] | audience_ids_by_team[team_id]
            bracket_id = public_team_brackets.get(team_id)
            public_members.append({
                "id": user_public_id[user["id"]],
                "name": user_names[user["id"]],
                "teamId": team_public_id.get(team_id),
                "team": team_name,
                "bracketId": bracket_id,
                "audienceIds": sorted(member_audiences),
                "audiences": audience_names(member_audiences),
                "score": user_scores[user["id"]],
                "solves": user_solve_counts[user["id"]],
                "solveRecords": sorted(solves_by_user[user["id"]], key=lambda row: row["date"]),
            })
            if team_id in team_ids:
                public_team_members[team_id].append({
                    "id": user_public_id[user["id"]],
                    "name": user_names[user["id"]],
                    "score": user_scores[user["id"]],
                    "audienceIds": sorted(member_audiences),
                })

        scored_ids = teams_with_scoring_events
        standings = []
        for team_id in scored_ids:
            standings.append({
                "id": team_public_id[team_id],
                "name": team_names[team_id],
                "score": team_scores[team_id],
                "solves": team_solve_counts[team_id],
                "bracketId": public_team_brackets[team_id],
                "audienceIds": sorted(audience_ids_by_team[team_id]),
                "members": sorted(public_team_members[team_id], key=lambda row: row["name"]),
                "memberCount": len(public_team_members[team_id]),
                "solveRecords": sorted(solves_by_team[team_id], key=lambda row: row["date"]),
                "_date": team_last_date.get(team_id, datetime.min.replace(tzinfo=timezone.utc)),
                "_id": team_last_id[team_id],
            })
        standings.sort(key=lambda row: (-row["score"], row["_date"], row["_id"], row["name"]))
        for rank, row in enumerate(standings, 1):
            row["rank"] = rank
            del row["_date"]
            del row["_id"]

        teams = []
        standing_by_id = {row["id"]: row for row in standings}
        for source in visible_teams:
            public_id = team_public_id[source["id"]]
            row = standing_by_id.get(public_id)
            teams.append({
                "id": public_id,
                "name": team_names[source["id"]],
                "score": row["score"] if row else 0,
                "solves": team_solve_counts[source["id"]],
                "bracketId": public_team_brackets[source["id"]],
                "audienceIds": sorted(audience_ids_by_team[source["id"]]),
                "members": sorted(public_team_members[source["id"]], key=lambda row: row["name"]),
                "memberCount": len(public_team_members[source["id"]]),
                "solveRecords": sorted(solves_by_team[source["id"]], key=lambda row: row["date"]),
                "rank": row["rank"] if row else None,
            })

        files_by_challenge = defaultdict(list)
        for file_row in source_files:
            challenge_id = file_row.get("challenge_id")
            if file_row.get("type") != "challenge" or challenge_id not in challenge_ids:
                continue
            source_path = export_member(file_row.get("location"))
            try:
                content = archive.read(source_path)
            except KeyError as exc:
                raise ValueError(f"Challenge file is missing from the export: {source_path}") from exc
            index = len(files_by_challenge[challenge_id]) + 1
            display_name = PurePosixPath(str(file_row.get("location", "")).replace("\\", "/")).name
            name = safe_filename(display_name)
            public_name = f"job-{challenge_public_id[challenge_id]}-file-{index}-{name}"
            output_path = DOWNLOADS / public_name
            output_path.write_bytes(content)
            public_downloads.add(public_name)
            files_by_challenge[challenge_id].append({
                "name": display_name or name,
                "url": f"archive/downloads/{public_name}",
                "size": len(content),
            })

        for existing in DOWNLOADS.iterdir():
            if existing.is_file() and existing.name.startswith("job-") and existing.name not in public_downloads:
                existing.unlink()

        challenges = []
        category_names = {}
        for challenge in visible_challenges:
            category = str(challenge.get("category") or "Uncategorised")
            category_key = category.casefold()
            category_names.setdefault(category_key, category)
            module = modules_by_id.get(challenge.get("module_id"))
            module_audience_ids = sorted(module_audiences[module["id"]]) if module else []
            challenges.append({
                "id": challenge_public_id[challenge["id"]],
                "name": challenge.get("name") or "Untitled job",
                "category": category_names[category_key],
                "moduleId": module["id"] if module else None,
                "moduleName": module.get("name") if module else None,
                "audiences": audience_names(module_audience_ids),
                "description": challenge.get("description") or "",
                "value": challenge_value[challenge["id"]],
                "solves": challenge_solves[challenge["id"]],
                "files": files_by_challenge[challenge["id"]],
            })

        team_names_by_public_id = {team_public_id[key]: value for key, value in team_names.items()}
        user_names_by_public_id = {user_public_id[key]: value for key, value in user_names.items()}
        audience_ids_by_public_member = {
            member["id"]: member["audienceIds"]
            for member in public_members
        }
        challenge_names_by_public_id = {
            challenge_public_id[row["id"]]: row.get("name") or "Untitled job"
            for row in visible_challenges
        }
        public_events.sort(key=lambda event: event["date"], reverse=True)
        for event in public_events:
            event["team"] = team_names_by_public_id[event.pop("teamId")]
            member_id = event.pop("memberId")
            event["member"] = user_names_by_public_id.get(member_id)
            event["audienceIds"] = audience_ids_by_public_member.get(member_id, [])
            event["challenge"] = challenge_names_by_public_id[event.pop("challengeId")]

        member_standings = [
            {
                "id": member["id"],
                "name": member["name"],
                "score": member["score"],
                "solves": member["solves"],
                "teamId": member["teamId"],
                "team": member["team"],
                "audienceIds": member["audienceIds"],
                "rank": rank,
            }
            for rank, member in enumerate(
                sorted(public_members, key=lambda row: (-row["score"], row["name"])),
                1,
            )
        ]
        snapshot = {
            "ctfName": str(config.get("ctf_name") or "CTUC CTF"),
            "ctfVersion": str(config.get("ctf_version") or ""),
            "start": config.get("start") or "",
            "end": config.get("end") or "",
            "brackets": [
                {"id": row["id"], "name": row["name"], "type": row["type"]}
                for row in sorted(brackets_by_id.values(), key=lambda row: row["id"])
            ],
            "audiences": [
                {"id": row["id"], "name": row["name"]}
                for row in sorted(audiences_by_id.values(), key=lambda row: row["id"])
            ],
            "modules": [
                {
                    "id": row["id"],
                    "name": row["name"],
                    "audienceIds": sorted(module_audiences[row["id"]]),
                    "audiences": audience_names(module_audiences[row["id"]]),
                }
                for row in sorted(modules_by_id.values(), key=lambda row: row["id"])
            ],
            "stats": {
                "challenges": len(challenges),
                "categories": len(category_names),
                "teamsScored": len(standings),
                "members": len(public_members),
                "solves": len(public_events),
                "files": sum(len(challenge["files"]) for challenge in challenges),
                "pointsOnOffer": sum(challenge["value"] for challenge in challenges),
            },
            "scoreNote": "Final scores use the challenge values and team awards stored in the CTFd export.",
            "standings": standings,
            "memberStandings": member_standings,
            "teams": teams,
            "members": public_members,
            "challenges": challenges,
            "events": public_events,
        }
        DATA_FILE.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print(
        "Built public snapshot: {} teams scored, {} visible challenges, {} public solves, {} handouts.".format(
            len(standings), len(challenges), len(public_events), snapshot["stats"]["files"]
        )
    )
    print(f"Data: {DATA_FILE}")
    print(f"Downloads: {DOWNLOADS}")


if __name__ == "__main__":
    main()
