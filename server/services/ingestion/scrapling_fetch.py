"""Scrapling-powered web scraper helper invoked by FeedMind AI Node backend.
Performs standard HTTP fetching via Scrapling Fetcher and detects CAPTCHA/anti-bot gates
without attempting to solve or bypass them.
"""
import json
import logging
import re
import sys
from urllib.parse import urljoin

# Ensure Windows cp1252 terminals never fail on Unicode web text & prevent INFO stdout pollution
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")
logging.disable(logging.CRITICAL)

CAPTCHA_MARKERS = (
    "cf-turnstile",
    "g-recaptcha",
    "h-captcha",
    "hcaptcha.com",
    "recaptcha/api",
    "verify you are human",
    "checking your browser",
    "altcha",
    "challenge-platform",
    "captcha-delivery",
)

IGNORE_TAGS = (
    "script",
    "style",
    "noscript",
    "svg",
    "iframe",
    "nav",
    "header",
    "footer",
    "aside",
    "form",
    "button",
)


def emit(payload, exit_code=0):
    print(json.dumps(payload, ensure_ascii=True), flush=True)
    if exit_code != 0:
        sys.exit(exit_code)


def main():
    if len(sys.argv) < 2 or not sys.argv[1].strip():
        emit({"ok": False, "error": "URL argument is required"}, exit_code=1)

    target_url = sys.argv[1].strip()
    try:
        from scrapling.fetchers import Fetcher

        page = Fetcher.get(target_url, timeout=18, follow_redirects=False)
        status = int(getattr(page, "status", 200) or 200)

        if status in (301, 302, 303, 307, 308):
            headers = getattr(page, "headers", None) or {}
            location = None
            if hasattr(headers, "items"):
                for k, v in headers.items():
                    if str(k).lower() == "location":
                        location = v
                        break
            if location:
                emit(
                    {
                        "ok": False,
                        "redirectUrl": urljoin(target_url, str(location).strip()),
                        "status": status,
                        "error": f"Redirect ({status})",
                    },
                    exit_code=0,
                )

        raw_body = ""
        if hasattr(page, "html_content") and page.html_content:
            raw_body = str(page.html_content)
        elif hasattr(page, "body") and page.body:
            raw_body = (
                page.body.decode("utf-8", errors="replace")
                if isinstance(page.body, (bytes, bytearray))
                else str(page.body)
            )
        elif hasattr(page, "text"):
            raw_body = str(page.text or "")

        lower_raw = raw_body.lower()
        if any(marker in lower_raw for marker in CAPTCHA_MARKERS):
            emit(
                {
                    "ok": False,
                    "captchaBlocked": True,
                    "error": (
                        "Target page is gated by a CAPTCHA or anti-bot verification challenge. "
                        "Cannot bypass CAPTCHA—please paste the article text directly (auto-saved as .txt) or upload a saved PDF/HTML file."
                    ),
                },
                exit_code=1,
            )

        if status and int(status) >= 400:
            emit({"ok": False, "error": f"HTTP {status} from {target_url}"}, exit_code=1)

        raw_bytes = len(raw_body.encode("utf-8", errors="ignore"))

        og_title = page.css('meta[property="og:title"]::attr(content)').get()
        doc_title = page.css("title::text").get()
        h1_title = page.css("h1::text").get()
        title = (og_title or doc_title or h1_title or target_url).strip()

        author = (
            page.css('meta[name="author"]::attr(content)').get()
            or page.css('meta[property="article:author"]::attr(content)').get()
            or ""
        ).strip()

        clean_text = ""
        if hasattr(page, "get_all_text"):
            article_nodes = page.css("article")
            if article_nodes:
                if len(article_nodes) == 1:
                    candidate = article_nodes[0].get_all_text(
                        separator=" ",
                        ignore_tags=IGNORE_TAGS,
                    )
                else:
                    parts = [
                        node.get_all_text(separator=" ", ignore_tags=IGNORE_TAGS)
                        for node in article_nodes
                    ]
                    candidate = " ".join(str(p or "").strip() for p in parts if p)
                candidate = re.sub(r"\s+", " ", str(candidate or "")).strip()
                if len(candidate) >= 120:
                    clean_text = candidate

            if not clean_text:
                main_nodes = page.css("main")
                if main_nodes:
                    candidate = main_nodes[0].get_all_text(
                        separator=" ",
                        ignore_tags=IGNORE_TAGS,
                    )
                    candidate = re.sub(r"\s+", " ", str(candidate or "")).strip()
                    if len(candidate) >= 120:
                        clean_text = candidate

            if not clean_text:
                clean_text = page.get_all_text(
                    separator=" ",
                    ignore_tags=IGNORE_TAGS,
                )
        else:
            clean_text = raw_body

        clean_text = re.sub(r"\s+", " ", str(clean_text or "")).strip()
        if not clean_text:
            emit(
                {
                    "ok": False,
                    "error": "No readable text extracted from target page (page may require JavaScript login or returned empty content).",
                },
                exit_code=1,
            )

        emit(
            {
                "ok": True,
                "title": title[:220],
                "author": author[:120],
                "cleanText": clean_text,
                "rawContent": raw_body[:120000],
                "rawBytes": raw_bytes,
                "scraper": "scrapling",
            },
            exit_code=0,
        )
    except SystemExit:
        raise
    except Exception as exc:
        emit({"ok": False, "error": str(exc)}, exit_code=1)


if __name__ == "__main__":
    main()
