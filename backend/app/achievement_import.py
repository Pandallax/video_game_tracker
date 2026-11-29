"""Pre-fill a game's achievement list (names, descriptions, rarity) from
Exophase, since Xbox has no open achievements API the way Completionator's
checklist endpoint covers OG Xbox prices. Unlocked is still yours to set per
achievement, same as adding one by hand.

Required for Mythic defaults to "base game only": Exophase lists each game's
achievements as separate <ul class="achievement"> groups, one per DLC/expansion,
with the base game always the first group on the page (confirmed against
Halo 3 -- group 1 is exactly its 49 base achievements, the other 4 groups are
Vidmaster Challenges/Map Pack DLC -- and Fallout 3 -- group 1 is its 50 base
achievements, the other 5 are its 5 DLC packs). Achievements from any later
group are imported with Required for Mythic off; you can still flip
individual ones back on if a DLC pack isn't actually missable for you.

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

# Platform -> candidate slugs to try, in order. Exophase's URL convention
# isn't consistent across its history: older pages use "xbox-360"/"xbox-one"/
# "xbox-series-x", but plenty of titles on every generation -- including some
# older ones -- sit under a single unified "xbox" bucket instead (confirmed
# against ~35 real titles while debugging a low hit rate).
PLATFORM_SLUGS: dict[str, list[str]] = {
    "Xbox 360": ["xbox-360", "xbox"],
    "Xbox One": ["xbox-one", "xbox"],
    "Xbox Series X|S": ["xbox-series-x", "xbox"],
    # OG Xbox has no entry: the original Xbox predates Microsoft's
    # Achievements/Gamerscore system entirely (introduced with Xbox 360).
}

# Titles where Exophase uses a shorter or restructured name with no general
# rule to derive it from (series subtitle dropped, roman numerals, etc.) --
# hand-verified one-off corrections, keyed on the exact Baserow title. The
# platform slug is still appended normally (e.g. "oblivion" -> ".../oblivion
# -xbox-360/achievements/").
TITLE_SLUG_OVERRIDES: dict[str, str] = {
    "Fable 3 [Not For Resale]": "fable-iii",
    "The Elder Scrolls IV: Oblivion": "oblivion",
    "The Elder Scrolls V: Skyrim": "skyrim",
    "Call of Duty 4: Modern Warfare": "call-of-duty-4",
    "Falling Skies: The Game": "falling-skies",
    "Lego Batman 2: DC Super Heroes": "lego-batman-2",
    "Lost Planet: Extreme Condition": "lost-planet",
    "The Witcher 2: Assassins of Kings": "the-witcher-2",
}

# Titles whose correct Exophase URL isn't "<slug>-<platform-slug>" at all --
# the title already names its own platform/edition, so the full slug is used
# as-is with no platform suffix appended.
FULL_SLUG_OVERRIDES: dict[str, str] = {
    "Minecraft: Xbox 360 Edition": "minecraft-xbox-360",
}


@dataclass(frozen=True)
class AchievementEntry:
    name: str
    description: str
    points: int
    rarity_pct: float | None
    rarity_label: str  # "Common", "Rare", "Very Rare", ... ("" if Exophase didn't show one)
    base_game: bool  # False for achievements in any DLC/expansion group


def slugify(title: str) -> str:
    # Drop bracketed edition/variant suffixes this collection sometimes adds
    # to a title (e.g. "[First Edition]") -- Exophase doesn't track those as
    # separate pages. Apostrophes are dropped outright rather than treated as
    # a separator ("Assassin's" -> "assassins", not "assassin-s").
    title = re.sub(r"\s*\[[^\]]*\]", "", title)
    title = title.replace("'", "").replace("’", "")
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
    for group_index, group in enumerate(soup.select("ul.achievement")):
        for li in group.select("li.award"):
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
                AchievementEntry(
                    name=name,
                    description=description,
                    points=points,
                    rarity_pct=rarity_pct,
                    rarity_label=rarity_label,
                    base_game=group_index == 0,
                )
            )
    return entries


def candidate_urls(title: str, platform: str) -> list[str]:
    if platform == "OG Xbox":
        raise ValueError("OG Xbox predates Xbox's Achievements/Gamerscore system -- nothing to import")
    if title in FULL_SLUG_OVERRIDES:
        return [f"{BASE_URL}/game/{FULL_SLUG_OVERRIDES[title]}/achievements/"]
    platform_slugs = PLATFORM_SLUGS.get(platform)
    if not platform_slugs:
        raise ValueError(f"No Exophase platform mapping for {platform!r}")
    slug = TITLE_SLUG_OVERRIDES.get(title) or slugify(title)
    return [f"{BASE_URL}/game/{slug}-{platform_slug}/achievements/" for platform_slug in platform_slugs]


def game_url(title: str, platform: str) -> str:
    """The first (most likely) candidate URL -- see candidate_urls() for the full list tried."""
    return candidate_urls(title, platform)[0]


async def fetch_achievements(title: str, platform: str) -> tuple[list[AchievementEntry], str]:
    """Returns (entries, the Exophase URL used). Tries each candidate URL in
    order; raises LookupError if none of them resolve."""
    urls = candidate_urls(title, platform)
    async with httpx.AsyncClient(headers={"User-Agent": USER_AGENT}, timeout=30, follow_redirects=True) as client:
        for url in urls:
            resp = await client.get(url)
            if resp.status_code == 404:
                continue
            resp.raise_for_status()
            entries = parse_achievements(resp.text)
            if entries:
                return entries, url
    raise LookupError(
        f"No Exophase achievements found for {title!r} ({platform}) -- tried {len(urls)} URL(s), "
        "the title/platform guess may not match their naming"
    )
