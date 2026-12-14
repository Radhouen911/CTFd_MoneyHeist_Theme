#!/usr/bin/env python3
"""Render the existing CTFd Jinja theme as read-only GitHub Pages HTML."""

import hashlib
import json
import shutil
from pathlib import Path
from types import SimpleNamespace

from jinja2 import Environment, FileSystemLoader, select_autoescape
from markupsafe import Markup


ROOT = Path(__file__).resolve().parents[1]
DATA_FILE = ROOT / "archive" / "data.json"
TEMPLATES = ROOT / "templates"


def objectify(data):
    if isinstance(data, dict):
        return SimpleNamespace(**{key: objectify(value) for key, value in data.items()})
    if isinstance(data, list):
        return [objectify(value) for value in data]
    return data


def route(endpoint, **values):
    if endpoint == "views.themes_beta":
        asset = f"/static/{values['path']}"
        version = values.get("v")
        return f"{asset}?v={version}" if version else asset
    if endpoint in {"views.static_html"}:
        return "/"
    routes = {
        "challenges.listing": "/challenges/",
        "scoreboard.listing": "/scoreboard/",
        "users.listing": "/users/",
        "teams.listing": "/teams/",
    }
    if endpoint in routes:
        return routes[endpoint]
    if endpoint == "users.public":
        return f"/users/{values['user_id']}/"
    if endpoint == "teams.public":
        return f"/teams/{values['team_id']}/"
    return "#"


def render(env, template_name, context, output):
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(env.get_template(template_name).render(**context), encoding="utf-8")


def prune_profiles(directory, valid_ids):
    directory.mkdir(parents=True, exist_ok=True)
    for existing in directory.iterdir():
        if (
            existing.name.isdecimal()
            and existing.is_dir()
            and not existing.is_symlink()
            and int(existing.name) not in valid_ids
        ):
            shutil.rmtree(existing)


def solve_objects(records):
    return [
        SimpleNamespace(
            id=row["id"],
            date=row["date"],
            challenge=objectify(row["challenge"]),
        )
        for row in records
    ]


def ordinal(value):
    suffix = "th" if 10 <= value % 100 <= 20 else {1: "st", 2: "nd", 3: "rd"}.get(value % 10, "th")
    return f"{value}{suffix}"


def main():
    if not DATA_FILE.is_file():
        raise SystemExit("archive/data.json is missing; build it with archive/build_snapshot.py first.")
    data = json.loads(DATA_FILE.read_text(encoding="utf-8"))
    asset_paths = (
        "static/css/dc.css",
        "static/css/dc-fx.css",
        "static/css/dc-pages.css",
        "static/js/dc-fx.js",
        "static/js/dc.js",
        "static/js/dc-board.js",
        "static/js/dc-pages.js",
        "static/js/dc-home.js",
        "archive/api.js",
        "archive/data.json",
    )
    asset_hash = hashlib.sha256()
    for asset_path in asset_paths:
        asset_hash.update(asset_path.encode("utf-8"))
        asset_hash.update(b"\0")
        asset_hash.update((ROOT / asset_path).read_bytes())
        asset_hash.update(b"\0")
    asset_version = asset_hash.hexdigest()[:12]
    brackets = {row["id"]: objectify(row) for row in data.get("brackets", [])}
    audiences = {row["id"]: objectify(row) for row in data.get("audiences", [])}
    env = Environment(
        loader=FileSystemLoader(TEMPLATES),
        autoescape=select_autoescape(("html", "xml")),
    )
    env.filters["isoformat"] = lambda value: value.isoformat() if hasattr(value, "isoformat") else value
    env.globals.update(
        url_for=route,
        authed=lambda: False,
        registration_visible=lambda: False,
        is_admin=lambda: False,
        scores_visible=lambda: True,
        lookup_country_code=lambda value: value,
        Plugins=SimpleNamespace(styles=Markup(""), scripts=Markup(""), user_menu_pages=[]),
        Session=SimpleNamespace(id=0, nonce=""),
        User=SimpleNamespace(name=None, email=None, verified=False),
        Team=SimpleNamespace(id=None, name=None),
        is_archive=True,
    )

    start = str(data.get("start") or "")
    end = str(data.get("end") or "")
    configs = SimpleNamespace(
        ctf_name=data.get("ctfName") or "CTUC CTF",
        ctf_small_icon="/static/assets/mask-icon.png",
        user_mode="teams",
        account_visibility="public",
        score_visibility="public",
        start=start,
        end=end,
        theme_settings={},
        theme_header=Markup(""),
        theme_footer=Markup(""),
    )
    common = {
        "archive": True,
        "archive_assets_version": asset_version,
        "archive_brackets": list(brackets.values()),
        "archive_audiences": list(audiences.values()),
        "Configs": configs,
        "Session": SimpleNamespace(id=0, nonce=""),
        "User": SimpleNamespace(name=None, email=None, verified=False),
        "Team": SimpleNamespace(id=None, name=None),
        "Plugins": SimpleNamespace(styles=Markup(""), scripts=Markup(""), user_menu_pages=[]),
        "request": SimpleNamespace(path="/", script_root=""),
        "content": "",
        "title": configs.ctf_name,
        "meta": Markup(""),
        "infos": [],
        "errors": [],
        "csrf_token": "",
        "authed": lambda: False,
        "registration_visible": lambda: False,
        "is_admin": lambda: False,
        "scores_visible": lambda: True,
        "lookup_country_code": lambda value: value,
    }

    render(env, "page.html", common, ROOT / "index.html")
    render(
        env,
        "challenges.html",
        {**common, "request": SimpleNamespace(path="/challenges/", script_root="")},
        ROOT / "challenges" / "index.html",
    )
    render(
        env,
        "scoreboard.html",
        {**common, "request": SimpleNamespace(path="/scoreboard/", script_root="")},
        ROOT / "scoreboard" / "index.html",
    )

    members = []
    for member_data in data["members"]:
        member = objectify(member_data)
        member.team_id = member_data.get("teamId")
        member.team_name = member_data.get("team", "")
        member.team = SimpleNamespace(name=member.team_name) if member.team_name else None
        member.bracket_id = member_data.get("bracketId")
        member.bracket = brackets.get(member.bracket_id)
        member.audience_ids = member_data.get("audienceIds", [])
        member.audiences = [audiences[audience_id] for audience_id in member.audience_ids if audience_id in audiences]
        member.oauth_id = None
        member.website = None
        member.affiliation = None
        member.country = None
        member.fields = []
        member.awards = []
        member.solves = solve_objects(member_data.get("solveRecords", []))
        members.append(member)

    teams = []
    member_by_id = {member.id: member for member in members}
    for team_data in data["teams"]:
        team = objectify(team_data)
        team.bracket_id = team_data.get("bracketId")
        team.bracket = brackets.get(team.bracket_id)
        team.audience_ids = team_data.get("audienceIds", [])
        team.audiences = [audiences[audience_id] for audience_id in team.audience_ids if audience_id in audiences]
        team.oauth_id = None
        team.website = None
        team.affiliation = None
        team.country = None
        team.fields = []
        team.captain_id = None
        team.members = []
        for member_data in team_data.get("members", []):
            member = member_by_id.get(member_data["id"])
            if member is not None:
                team.members.append(
                    SimpleNamespace(
                        id=member.id,
                        name=member.name,
                        score=member.score,
                        bracket_id=member.bracket_id,
                        bracket=member.bracket,
                    )
                )
        team.solves = solve_objects(team_data.get("solveRecords", []))
        team.awards = []
        teams.append(team)

    users_page = SimpleNamespace(items=members, page=1, pages=1, next_num=None)
    teams_page = SimpleNamespace(items=teams, page=1, pages=1, next_num=None)
    directory_context = {**common, "q": "", "field": "", "prev_page": "", "next_page": ""}
    render(env, "users/users.html", {**directory_context, "request": SimpleNamespace(path="/users/", script_root=""), "users": users_page}, ROOT / "users" / "index.html")
    render(env, "teams/teams.html", {**directory_context, "request": SimpleNamespace(path="/teams/", script_root=""), "teams": teams_page}, ROOT / "teams" / "index.html")

    user_standings = sorted(members, key=lambda member: (-member.score, member.name))
    for rank, member in enumerate(user_standings, 1):
        account = SimpleNamespace(place=ordinal(rank), score=member.score)
        context = {
            **common,
            "request": SimpleNamespace(path=f"/users/{member.id}/", script_root=""),
            "user": member,
            "account": account,
        }
        render(env, "users/public.html", context, ROOT / "users" / str(member.id) / "index.html")

    for team in teams:
        rank = team.rank
        context = {
            **common,
            "request": SimpleNamespace(path=f"/teams/{team.id}/", script_root=""),
            "team": team,
            "place": ordinal(rank) if rank else None,
            "score": team.score,
            "awards": [],
            "solves": team.solves,
        }
        render(env, "teams/public.html", context, ROOT / "teams" / str(team.id) / "index.html")

    prune_profiles(ROOT / "users", {member.id for member in members})
    prune_profiles(ROOT / "teams", {team.id for team in teams})

    generated = [
        ROOT / "index.html",
        ROOT / "challenges" / "index.html",
        ROOT / "scoreboard" / "index.html",
        ROOT / "users" / "index.html",
        ROOT / "teams" / "index.html",
    ]
    generated.extend(ROOT / "users" / str(member.id) / "index.html" for member in members)
    generated.extend(ROOT / "teams" / str(team.id) / "index.html" for team in teams)
    print(f"Rendered {len(generated)} pages from the existing Jinja templates.")


if __name__ == "__main__":
    main()
