#!/usr/bin/env python3
"""Fetch RSS/Atom feeds and write data/news.json for the Kiosk app.

Standard library only, so it runs in GitHub Actions without installs.
Usage: python3 scripts/fetch_news.py
"""
from __future__ import annotations

import concurrent.futures as cf
import email.utils
import hashlib
import html
import json
import re
import sys
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "news.json"
SOURCES_FILE = ROOT / "scripts" / "sources.json"

UA = "Mozilla/5.0 (compatible; KioskNewsReader/1.0)"
MAX_PER_FEED = 25  # per feed; video channels are capped by their feed (15)
MAX_AGE_HOURS = 72
OG_IMAGE_LOOKUPS = 120  # at most this many article pages fetched for a missing image

NS = {
    "media": "http://search.yahoo.com/mrss/",
    "atom": "http://www.w3.org/2005/Atom",
    "content": "http://purl.org/rss/1.0/modules/content/",
    "dc": "http://purl.org/dc/elements/1.1/",
    "yt": "http://www.youtube.com/xml/schemas/2015",
}

# Headlines about AI get their own topic, whatever section they came from.
AI_PATTERN = re.compile(
    r"\b(AI|A\.I\.|KI|MI|AGI|LLMs?|GPT[-\w.]*|ChatGPT|OpenAI|Anthropic|Claude|Gemini|DeepMind|Copilot|Mistral|"
    r"chatbots?|machine learning|artificial intelligence|künstliche[rn]? Intelligenz|mesterséges intelligenci\w*|"
    r"Sprachmodell\w*|nyelvi modell\w*|AI-\w+|KI-\w+|MI-\w+|\w+-AI|\w+-KI)\b"
)
AI_RETOPIC_FROM = {"tech", "business", "top", "science"}

# Section names (URL path segments, RSS category tags) that map an article to a topic.
# Order matters: the first topic with a match wins ("politik/ausland" -> world).
TOPIC_SECTIONS = {
    "sport": ["sport", "sports", "football", "foci", "fussball", "tennis", "formula1", "f1"],
    "tech": ["tech", "technology", "techtud", "digital", "netzwelt", "gadgets", "ai", "software", "games"],
    "science": ["science", "tudomany", "wissen", "wissenschaft", "health", "egeszseg", "gesundheit",
                "environment", "klima", "climate", "space", "zukunft"],
    "business": ["business", "gazdasag", "wirtschaft", "economy", "money", "finance", "penz", "markets",
                 "boerse", "befektetes", "uzlet", "unternehmen", "fn"],
    "culture": ["culture", "kultura", "kultur", "kult", "arts", "film", "music", "zene", "books", "konyv",
                "entertainment", "lifestyle", "eletmod", "elet", "panorama"],
    "world": ["world", "kulfold", "ausland", "international", "europe", "europa", "vilag", "us-news",
              "middle-east", "africa", "asia", "americas"],
    "politics": ["politics", "politika", "politik", "election", "valasztas", "wahl", "itthon", "belfold", "inland"],
}


def fetch(url: str, timeout: int = 15) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def text(el) -> str:
    return "".join(el.itertext()).strip() if el is not None else ""


def clean_html(s: str, limit: int = 320) -> str:
    s = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", s or "", flags=re.S | re.I)
    s = re.sub(r"<[^>]+>", " ", s)
    s = html.unescape(s)
    s = re.sub(r"\s+", " ", s).strip()
    if len(s) > limit:
        s = s[:limit].rsplit(" ", 1)[0].rstrip(",.;:") + "…"
    return s


def parse_date(s: str) -> float | None:
    s = (s or "").strip()
    if not s:
        return None
    try:
        return email.utils.parsedate_to_datetime(s).timestamp()
    except (TypeError, ValueError):
        pass
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()
    except ValueError:
        return None


def upgrade_image(url: str) -> str:
    """Ask image CDNs for a bigger rendition where the URL pattern allows it."""
    if not url:
        return url
    url = html.unescape(url)
    # BBC: https://ichef.bbci.co.uk/ace/standard/240/... -> 976
    url = re.sub(r"(ichef\.bbci\.co\.uk/(?:ace/standard|news)/)\d+/", r"\g<1>976/", url)
    return url


def find_image(item) -> str:
    best, best_w = "", -1
    for tag in ("media:content", "media:thumbnail", "media:group/media:content"):
        for m in item.findall(tag, NS):
            u = m.get("url", "")
            medium = m.get("medium", "image")
            mtype = m.get("type", "")
            if not u or (medium != "image" and not mtype.startswith("image")):
                continue
            w = int(m.get("width") or 0)
            if w > best_w:
                best, best_w = u, w
    if best:
        return best
    for enc in item.findall("enclosure"):
        if enc.get("type", "").startswith("image") and enc.get("url"):
            return enc.get("url")
    for enc in item.findall("atom:link", NS):
        if enc.get("rel") == "enclosure" and enc.get("type", "").startswith("image"):
            return enc.get("href", "")
    for tag in ("content:encoded", "description", "atom:content", "atom:summary"):
        raw = text(item.find(tag, NS)) or (item.find(tag, NS).text if item.find(tag, NS) is not None else "")
        m = re.search(r"<img[^>]+src=[\"']([^\"']+)", raw or "")
        if m:
            return m.group(1)
    return ""


def classify(source: dict, link: str, cats: list[str]) -> str:
    if source.get("topic"):
        return source["topic"]
    # Every path segment except the last one (the article slug) is a section name.
    segments = [seg.lower() for seg in urllib.parse.urlparse(link).path.split("/") if seg][:-1]
    labels = {c.strip().lower() for c in cats if c.strip()}
    for topic, words in TOPIC_SECTIONS.items():
        if any(w in segments or w in labels for w in words):
            return topic
    return source.get("default_topic", "top")


def clean_video_description(s: str) -> str:
    """First paragraph of a YouTube description, without links, hashtags or sponsor lines."""
    keep = []
    for line in (s or "").splitlines():
        line = line.strip()
        if not line:
            if keep:
                break
            continue
        if re.search(r"https?://|sponsor|patreon|use code|subscribe|merch", line, re.I):
            continue
        keep.append(line)
    out = re.sub(r"#\w+", "", " ".join(keep))
    return clean_html(out, 280)


def mostly_latin(s: str) -> bool:
    letters = [c for c in s if c.isalpha()]
    # English headlines are almost pure ASCII; this drops other scripts and most other languages.
    return not letters or sum(c.isascii() for c in letters) / len(letters) > 0.97


def parse_feed(source: dict) -> list[dict]:
    raw = fetch(source["url"])
    root = ET.fromstring(raw)
    is_atom = root.tag.endswith("feed")
    items = root.findall("atom:entry", NS) if is_atom else root.iter("item")
    out = []
    for item in items:
        if is_atom:
            title = text(item.find("atom:title", NS))
            link_el = next((l for l in item.findall("atom:link", NS) if l.get("rel", "alternate") == "alternate"), None)
            link = link_el.get("href", "") if link_el is not None else ""
            summary = text(item.find("atom:summary", NS)) or text(item.find("atom:content", NS))
            date = text(item.find("atom:published", NS)) or text(item.find("atom:updated", NS))
            cats = [c.get("term", "") for c in item.findall("atom:category", NS)]
            if source.get("kind") == "video":
                summary = clean_video_description(text(item.find("media:group/media:description", NS)))
        else:
            title = text(item.find("title"))
            link = text(item.find("link")) or text(item.find("guid"))
            summary = text(item.find("description")) or text(item.find("content:encoded", NS))
            date = text(item.find("pubDate")) or text(item.find("dc:date", NS))
            cats = [text(c) for c in item.findall("category")]
        title = clean_html(title, 240)
        if not title or not link.startswith("http"):
            continue
        ts = parse_date(date) or time.time()
        if re.search(r"\((x|X|PR|Anzeige|advertorial)\)\s*$|^(Anzeige|Advertorial|Sponsored)\b", title):
            continue  # paid content: Hungarian sites mark it "(x)"
        if source["lang"] == "en" and not mostly_latin(title):
            continue  # e.g. Medium tag feeds mix in other scripts
        summary = clean_html(summary)
        if summary.lower().startswith(title.lower()[:40]):
            summary = summary[len(title):].strip(" -–—:") if len(summary) > len(title) + 20 else ""
        summary = re.sub(r"\s*(Continue reading on .*|Read more.*|The post .* appeared first on .*)$", "", summary, flags=re.I)
        summary = summary.lstrip(" .,;:-–—|")
        if summary.lower() in {"none", "null", "undefined"}:
            summary = ""
        if source.get("require_ai") and not AI_PATTERN.search(f"{title} {summary}"):
            continue  # open tag feeds attract spam; keep only posts that are actually about AI
        topic = classify(source, link, cats)
        if topic in AI_RETOPIC_FROM and AI_PATTERN.search(title):
            topic = "ai"
        art = {
            "id": hashlib.sha1(link.encode()).hexdigest()[:12],
            "title": title,
            "summary": summary,
            "link": link,
            "image": upgrade_image(find_image(item)),
            "source": source["id"],
            "lang": source["lang"],
            "topic": topic,
            "ts": int(ts),
        }
        if source.get("kind") == "video":
            vid = text(item.find("yt:videoId", NS))
            if not vid:
                continue
            art["kind"] = "short" if "/shorts/" in link else "video"
            art["video"] = vid
            art["image"] = f"https://i.ytimg.com/vi/{vid}/{'oardefault' if art['kind'] == 'short' else 'hqdefault'}.jpg"
            stats = item.find("media:group/media:community/media:statistics", NS)
            if stats is not None and stats.get("views", "").isdigit():
                art["views"] = int(stats.get("views"))
        out.append(art)
        if len(out) >= MAX_PER_FEED:
            break
    return out


def url_ok(url: str) -> bool:
    try:
        req = urllib.request.Request(url, method="HEAD", headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=8) as r:
            return r.status == 200
    except Exception:
        return False


def og_image(url: str) -> str:
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=8) as r:
            head = r.read(200_000).decode("utf-8", "ignore")
    except Exception:
        return ""
    for pat in (
        r'<meta[^>]+property=["\']og:image(?::url)?["\'][^>]+content=["\']([^"\']+)',
        r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+property=["\']og:image(?::url)?["\']',
        r'<meta[^>]+name=["\']twitter:image["\'][^>]+content=["\']([^"\']+)',
    ):
        m = re.search(pat, head, re.I)
        if m:
            return upgrade_image(m.group(1))
    return ""


def main() -> int:
    sources = json.loads(SOURCES_FILE.read_text())
    previous = {}
    if OUT.exists():
        try:
            previous = {a["id"]: a for a in json.loads(OUT.read_text()).get("articles", [])}
        except (ValueError, KeyError):
            previous = {}

    articles: dict[str, dict] = {}
    status = {}
    with cf.ThreadPoolExecutor(max_workers=12) as pool:
        futures = {pool.submit(parse_feed, s): s for s in sources}
        for fut in cf.as_completed(futures):
            s = futures[fut]
            try:
                items = fut.result()
                status[s["id"]] = len(items)
                for a in items:
                    # The same story often sits in several section feeds; keep the first.
                    articles.setdefault(a["id"], a)
            except Exception as e:  # one broken feed must not break the run
                status[s["id"]] = f"error: {e.__class__.__name__}: {e}"[:160]

    # Drop repeats of the same headline (tag feeds overlap), keeping the earliest copy.
    by_title = {}
    for a in sorted(articles.values(), key=lambda a: a["ts"]):
        by_title.setdefault(re.sub(r"\W+", " ", a["title"].lower()).strip(), a)
    articles = {a["id"]: a for a in by_title.values()}

    now = time.time()
    max_age = {s["id"]: s.get("max_age_hours", MAX_AGE_HOURS) for s in sources}
    arts = [a for a in articles.values() if a["ts"] >= now - max_age[a["source"]] * 3600]
    for a in arts:
        a["ts"] = min(a["ts"], int(now))  # some feeds put dates in the future

    # Reuse images found in earlier runs, then look up the rest on the article page.
    missing = []
    for a in arts:
        if not a["image"] and not a.get("kind") and previous.get(a["id"], {}).get("image"):
            a["image"] = previous[a["id"]]["image"]
        if not a["image"]:
            missing.append(a)
    missing.sort(key=lambda a: -a["ts"])

    # Shorts have a tall thumbnail only sometimes; otherwise use the standard one.
    shorts = [a for a in arts if a.get("kind") == "short"]
    unchecked = [a for a in shorts if "oardefault" in a["image"]]
    with cf.ThreadPoolExecutor(max_workers=16) as pool:
        for a, ok in zip(unchecked, pool.map(lambda a: url_ok(a["image"]), unchecked)):
            if not ok:
                a["image"] = a["image"].replace("oardefault", "hqdefault")
    with cf.ThreadPoolExecutor(max_workers=16) as pool:
        for a, img in zip(missing[:OG_IMAGE_LOOKUPS], pool.map(lambda a: og_image(a["link"]), missing[:OG_IMAGE_LOOKUPS])):
            a["image"] = img

    arts.sort(key=lambda a: -a["ts"])
    payload = {
        "updated": int(now),
        "sources": [{k: s[k] for k in ("id", "name", "lang", "color", "home") if k in s} | ({"kind": s["kind"]} if s.get("kind") else {}) for s in sources],
        "status": status,
        "articles": arts,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")))

    ok = sum(1 for v in status.values() if isinstance(v, int) and v > 0)
    print(f"{len(arts)} articles from {ok}/{len(sources)} feeds -> {OUT.relative_to(ROOT)}")
    for sid, v in sorted(status.items()):
        if not isinstance(v, int) or v == 0:
            print(f"  ! {sid}: {v}", file=sys.stderr)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
