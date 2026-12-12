import json
import os
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import urlopen

base = os.environ.get("DATECLEAR_URL", "https://dateclear.nuttakul-sv.workers.dev")
query = urlencode({"text": "03/04/2027", "locale": "en-GB", "today": "2026-12-11"})
try:
    with urlopen(f"{base}/v1/interpret?{query}", timeout=15) as response:
        if response.headers.get_content_type() != "application/json":
            raise SystemExit("Expected a JSON response.")
        result = json.load(response)
except HTTPError as error:
    if error.headers.get_content_type() != "application/json":
        raise SystemExit(f"HTTP {error.code}")
    detail = json.load(error)
    raise SystemExit(detail["error"]["message"])

print("Multiple dates are possible:" if result["ambiguous"] else "Date readings:")
for reading in result["readings"]:
    print(f'{reading["order"]}: {reading["date"]} — {reading["label"]}')
print(json.dumps(result, ensure_ascii=False, indent=2))
