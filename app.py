import os
import re
import datetime
import xml.etree.ElementTree as ET
import requests
from flask import Flask, render_template, jsonify, request

app = Flask(__name__)

# Configuration
FEED_URL = "https://docs.cloud.google.com/feeds/bigquery-release-notes.xml"
CACHE_DURATION_MINUTES = 10

# Simple in-memory cache
_cache = {
    "data": None,
    "last_fetched": None
}

def clean_html_tags(html_content):
    """Removes HTML tags from text for sharing/tweeting."""
    # Replace links with text (href) if needed, or just remove all tags
    # First, let's replace <a href="url">text</a> with "text (url)" to preserve links in tweets
    text_with_links = re.sub(
        r'<a\s+(?:[^>]*?\s+)?href="([^"]*)"[^>]*>(.*?)</a>',
        r'\2 (\1)',
        html_content,
        flags=re.IGNORECASE
    )
    # Strip all other HTML tags
    clean_text = re.sub(r'<[^<]+?>', '', text_with_links)
    # Collapse multiple spaces/newlines
    clean_text = re.sub(r'\s+', ' ', clean_text).strip()
    return clean_text

def parse_feed_content(content_html):
    """Splits entry content by <h3> headers to extract individual updates."""
    if not content_html:
        return []
        
    # Find all h3 tags and split content
    # Look for <h3>Title</h3> followed by content until the next <h3>
    matches = list(re.finditer(r'<h3>(.*?)</h3>', content_html, re.IGNORECASE))
    updates = []
    
    for i, match in enumerate(matches):
        update_type = match.group(1).strip()
        start = match.end()
        end = matches[i+1].start() if i + 1 < len(matches) else len(content_html)
        content_block = content_html[start:end].strip()
        
        updates.append({
            "type": update_type,
            "content_html": content_block,
            "content_text": clean_html_tags(content_block)
        })
        
    # Fallback if there are no h3 tags
    if not updates and content_html.strip():
        updates.append({
            "type": "General",
            "content_html": content_html,
            "content_text": clean_html_tags(content_html)
        })
        
    return updates

def fetch_and_parse_notes():
    """Fetches and parses the Atom XML feed from GCP."""
    try:
        response = requests.get(FEED_URL, timeout=15)
        response.raise_for_status()
        
        # Parse XML
        ns = {"atom": "http://www.w3.org/2005/Atom"}
        root = ET.fromstring(response.content)
        
        parsed_entries = []
        for entry in root.findall("atom:entry", ns):
            title = entry.find("atom:title", ns)
            date_str = title.text if title is not None else "Unknown Date"
            
            updated_elem = entry.find("atom:updated", ns)
            updated_str = updated_elem.text if updated_elem is not None else ""
            
            link_elem = entry.find("atom:link[@rel='alternate']", ns)
            link = link_elem.attrib.get("href") if link_elem is not None else "https://cloud.google.com/bigquery/docs/release-notes"
            
            content_elem = entry.find("atom:content", ns)
            content_html = content_elem.text if content_elem is not None else ""
            
            updates = parse_feed_content(content_html)
            
            parsed_entries.append({
                "date": date_str,
                "updated": updated_str,
                "link": link,
                "updates": updates
            })
            
        return parsed_entries, None
    except Exception as e:
        return None, str(e)

@app.route("/")
def index():
    """Serves the main application page."""
    return render_template("index.html")

@app.route("/api/release-notes")
def get_release_notes():
    """API endpoint to get parsed release notes. Supports ?refresh=true."""
    force_refresh = request.args.get("refresh", "false").lower() == "true"
    now = datetime.datetime.now(datetime.timezone.utc)
    
    # Check cache viability
    use_cache = (
        not force_refresh and 
        _cache["data"] is not None and 
        _cache["last_fetched"] is not None and 
        (now - _cache["last_fetched"]) < datetime.timedelta(minutes=CACHE_DURATION_MINUTES)
    )
    
    if use_cache:
        return jsonify({
            "status": "success",
            "source": "cache",
            "last_fetched": _cache["last_fetched"].isoformat(),
            "data": _cache["data"]
        })
        
    # Fetch fresh data
    data, error = fetch_and_parse_notes()
    
    if error:
        # If fetch fails, fallback to stale cache if available
        if _cache["data"] is not None:
            return jsonify({
                "status": "warning",
                "source": "stale_cache",
                "message": f"Failed to fetch fresh data: {error}. Serving cached data.",
                "last_fetched": _cache["last_fetched"].isoformat(),
                "data": _cache["data"]
            })
        return jsonify({
            "status": "error",
            "message": f"Failed to retrieve release notes: {error}"
        }), 500
        
    # Update cache
    _cache["data"] = data
    _cache["last_fetched"] = now
    
    return jsonify({
        "status": "success",
        "source": "network",
        "last_fetched": now.isoformat(),
        "data": data
    })

if __name__ == "__main__":
    # Get port from environment or default to 5000
    port = int(os.environ.get("PORT", 5000))
    app.run(host="0.0.0.0", port=port, debug=True)
