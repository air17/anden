"""Line 6 is circular: CRTM direction 1 is anticlockwise, 2 clockwise.

Official CRTM replacement-service map documents Andén 1/2:
https://crtm.es/media/e5dn20ap/2503-dina3-cortel6-marzo25-v6.pdf
A terminal name alone is not proof of direction (both directions can have
the same published destination during engineering works).
"""
import re
import unicodedata


def line6_platform(destination, explicit=None, *, crtm_direction=None):
    """Return the unambiguous platform from operator data, otherwise None.

    OKTransit lineDirection uses a different convention: do not pass it as
    crtm_direction. Its lineBound contains the actual platform/direction.
    """
    value = str(explicit or '').strip()
    if value in ('1', '2'):
        return value
    name = ''.join(c for c in unicodedata.normalize('NFD', destination.casefold())
                   if not unicodedata.combining(c))
    numbered = re.search(r'\b(?:anden|via|platform|track)\s*([12])\b', name)
    if numbered:
        return numbered[1]
    # CRTM's itinerary direction, not a heuristic based on the destination.
    value = str(crtm_direction or '').strip()
    if value in ('1', '2'):
        return value
    if re.search(r'\b(?:antihorario|anti[- ]?clockwise|counter[- ]?clockwise)\b', name):
        return '1'
    if re.search(r'\b(?:horario|clockwise)\b', name):
        # Avoid treating generic "horario" (timetable) as a direction.
        if re.search(r'\bsentido\s+horario\b|\bclockwise\b', name):
            return '2'
    return None


def clean_line6_destination(destination):
    """Remove a separately displayed platform from a provider's headsign."""
    return re.sub(r'^\s*(?:And[eé]n|V[ií]a|Platform|Track)\s+[12]\s*[-–—]\s*', '',
                  re.sub(r'\s*[-–—]\s*(?:And[eé]n|V[ií]a|Platform|Track)\s+[12]\s*$', '', destination,
                         flags=re.I), flags=re.I).strip()
