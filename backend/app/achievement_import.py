"""Pre-fill a game's achievement list (names, descriptions, rarity) from
Exophase, since Xbox has no open achievements API the way Completionator's
checklist endpoint covers OG Xbox prices. This only fills in the list --
Unlocked and Required for Mythic are still yours to set per achievement
(missable or no-longer-obtainable ones should stay unflagged), same as adding
one by hand.

Exophase's own site search is disallowed by robots.txt (`Disallow: /search`),
so this guesses the game's page from its title using Exophase's own slug
convention (`/game/<slugified-title>-<platform-slug>/achievements/`) and
verifies the page actually exists before parsing -- a wrong guess raises
LookupError rather than silently returning nothing.
"""
import re
from dataclasses import dataclass

import httpx
from bs4 import BeautifulSoup

BASE_URL = "https://www.exophase.com"
USER_AGENT = "video-game-tracker-achievement-import/1.0 (personal hobby project; contact pandallax@pandallax.com)"

PLATFORM_SLUGS = {
    "OG Xbox": "xbox",
    "Xbox 360": "xbox-360",
    "Xbox One": "xbox-one",
    "Xbox Series X|S": "xbox-series-x",
}


@dataclass(frozen=True)
class AchievementEntry:
    name: str
    description: str
    points: int
    rarity_pct: float | None
    rarity_label: str  # "Common", "Rare", "Very Rare", ... ("" if Exophase didn't show one)


def slugify(title: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")


def _parse_rarity(span) -> tuple[float | None, str]:
    if span is None:
        return None, ""
    tip = span.get("data-tippy-content") or ""
    label_match = re.match(r"([A-Za-z ]+)", tip)
    label = label_match.group(1).strip() if label_match else ""
    pct_match = re.search(r"([\d.]+)%", span.get_text())
    pct = float(pct_match.group(1)) if pct_match else None
    return pct, label


def parse_achievements(html: str) -> list[AchievementEntry]:
    soup = BeautifulSoup(html, "lxml")
    entries = []
    for li in soup.select("ul.achievement li.award"):
        title_a = li.select_one(".award-title a")
        if title_a is None:
            continue
        name = title_a.get_text(strip=True)
        if not name:
            continue
        desc_p = li.select_one(".award-description p")
        description = desc_p.get_text(" ", strip=True) if desc_p else ""
        points_span = li.select_one(".award-points span")
        points_text = points_span.get_text(strip=True) if points_span else ""
        points = int(points_text) if points_text.isdigit() else 0
        rarity_pct, rarity_label = _parse_rarity(li.select_one(".award-average span"))
        entries.append(
            AchievementEntry(name=name, description=description, points=points, rarity_pct=rarity_pct, rarity_label=rarity_label)
        )
    return entries


def game_url(title: str, platform: str) -> str:
    platform_slug = PLATFORM_SLUGS.get(platform)
    if platform_slug is None:
        raise ValueError(f"No Exophase platform mapping for {platform!r}")
    return f"{BASE_URL}/game/{slugify(title)}-{platform_slug}/achievements/"


async def fetch_achievements(title: str, platform: str) -> tuple[list[AchievementEntry], str]:
    """Returns (entries, the Exophase URL used). Raises LookupError if no page
    exists at the guessed URL."""
    url = game_url(title, platform)
    async with httpx.AsyncClient(headers={"User-Agent": USER_AGENT}, timeout=30, follow_redirects=True) as client:
        resp = await client.get(url)
    if resp.status_code == 404:
        raise LookupError(f"No Exophase page found at {url} -- the title/platform guess may not match their naming")
    resp.raise_for_status()
    entries = parse_achievements(resp.text)
    if not entries:
        raise LookupError(f"{url} loaded but no achievements were found on it")
    return entries, url
