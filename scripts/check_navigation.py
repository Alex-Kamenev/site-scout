"""Check internal HTML links and anchors in the static Site Scout release."""

import argparse
from html.parser import HTMLParser
from pathlib import Path, PurePosixPath
from posixpath import normpath
from urllib.parse import unquote, urljoin, urlsplit


DIST = Path(__file__).resolve().parents[1] / "dist"
ORIGIN = "https://site-scout.test"
REQUIRED_PAGES = ("index.html", "brief.html", "process.html")


class Page(HTMLParser):
    """Collect link targets and anchor IDs with their source line numbers."""

    def __init__(self, text):
        super().__init__()
        self.ids = set()
        self.duplicates = []
        self.links = []
        self.feed(text)
        self.close()

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        line = self.getpos()[0]
        anchor = attrs.get("id")
        if anchor is not None:
            if anchor in self.ids:
                self.duplicates.append((line, anchor))
            self.ids.add(anchor)
        if tag in {"a", "area"} and attrs.get("href") is not None:
            self.links.append((line, attrs["href"].strip()))


def target_file(files, url_path):
    """Find a static file or the HTML page behind a clean URL."""
    path = PurePosixPath(normpath(unquote(url_path)).lstrip("/"))
    target = path.as_posix()
    if target in files and not url_path.endswith("/"):
        return files[target]
    index = (path / "index.html").as_posix()
    if index in files:
        return files[index]
    if path.name and not path.suffix and not url_path.endswith("/"):
        return files.get(path.with_suffix(".html").as_posix())
    return None


def audit(dist):
    """Return all broken internal links and duplicate IDs in one pass."""
    # Match URL path casing exactly even when running on a case-insensitive filesystem.
    files = {path.relative_to(dist).as_posix(): path for path in sorted(dist.rglob("*")) if path.is_file()}
    problems = [f"Missing required page: {name}" for name in REQUIRED_PAGES if name not in files]
    pages = {path: Page(path.read_text(encoding="utf-8")) for name, path in files.items() if name.endswith(".html")}
    count = 0
    for path, page in pages.items():
        name = path.relative_to(dist).as_posix()
        base = f"{ORIGIN}/{name}"
        problems.extend(f"{name}:{line}: duplicate ID {anchor!r}" for line, anchor in page.duplicates)
        for line, href in page.links:
            try:
                url = urlsplit(urljoin(base, href))
            except ValueError:
                problems.append(f"{name}:{line}: invalid link {href!r}")
                continue
            if f"{url.scheme}://{url.netloc}" != ORIGIN:
                continue
            count += 1
            target = target_file(files, url.path)
            if target is None:
                problems.append(f"{name}:{line}: missing target for {href!r}")
                continue
            anchor = unquote(url.fragment)
            if anchor and target in pages and anchor not in pages[target].ids and anchor.lower() != "top":
                problems.append(f"{name}:{line}: missing ID {anchor!r} in {target.relative_to(dist).as_posix()}")
    return len(pages), count, problems


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dist", type=Path, nargs="?", default=DIST, help="Directory containing built HTML pages")
    pages, links, problems = audit(parser.parse_args().dist.resolve())
    if problems:
        parser.exit(1, "\n".join(problems) + "\n")
    print(f"Navigation verified {links} internal links across {pages} pages.")


if __name__ == "__main__":
    main()
