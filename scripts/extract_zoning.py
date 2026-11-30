"""Match listed storefront addresses to city and county parcel and zoning records."""

import argparse
import json
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen


DATA = Path(__file__).resolve().parents[1] / "dist" / "data"
CITY_LAYERS = "https://services1.arcgis.com/k3vhq11XkBNeeOfM/arcgis/rest/services"
CITY_ADDRESSES = f"{CITY_LAYERS}/Addresses/FeatureServer/0"
CITY_PARCELS = f"{CITY_LAYERS}/Parcels/FeatureServer/0"
CITY_ZONING = f"{CITY_LAYERS}/ZoningDistricts/FeatureServer/0"
CITY_HISTORIC = f"{CITY_LAYERS}/CityOldAndHistoricDistrict/FeatureServer/0"
CITY_PARCEL_ADDRESSES = "https://geodev.richmondgov.com/map/rest/services/Energov/Ener/MapServer/0"
CITY_MAP = "https://cor.maps.arcgis.com/apps/instant/basic/index.html?appid=c449cc3ec1df41c79bb904e8da055e2a"
CITY_REVIEW = "https://www.rva.gov/planning-development-review/zoning-administration"
CITY_RULES = (
    "https://richmondva.legistar.com/ViewReport.ashx?Extra=WithText&GID=387"
    "&GUID=4ECE02EB-71AD-4F5D-89A2-C2FD9BF68106&ID=7020120&M=R&N=Master"
)

COUNTY_LAYERS = "https://maps.civ.quest/arcgis/rest/services/Hanover/Public/FeatureServer"
COUNTY_MAP = "https://parcelmap.hanovercounty.gov/"
COUNTY_REVIEW = "https://www.hanovercounty.gov/208/Determine-the-Zoning"
COUNTY_RULES = "https://www.hanovercounty.gov/357/Ordinances"
FOOD = {"coffee", "restaurant", "pizza", "ramen", "sushi"}

# The district's food-service and personal-service clauses in adopted ORD 2024-314.
CITY_DISTRICTS = {
    "UB": ("30-433.2", 45),
    "B-1": ("30-434.1", 56),
    "B-4": ("30-440.1", 86),
    "B-5": ("30-442.1", 94),
    "B-6": ("30-444.2", 101),
    "TOD-1": ("30-457.2", 155),
}


def sql_text(string):
    return "'" + string.replace("'", "''") + "'"


def query_url(layer, fields, **options):
    return f"{layer}/query?{urlencode(dict(f='json', outFields=fields, returnGeometry='false') | options)}"


def query(layer, fields, *, where="1=1", point=None, geometry=False):
    """Request only the attributes needed to match an address and cite its district."""
    params = {"where": where, "returnGeometry": str(geometry).lower()}
    if point:
        params |= {"geometry": ",".join(map(str, point)), "geometryType": "esriGeometryPoint",
                   "inSR": "4326", "spatialRel": "esriSpatialRelIntersects"}
    if geometry:
        params["outSR"] = "4326"
    with urlopen(query_url(layer, fields, **params), timeout=15) as response:
        payload = json.load(response)
    if "error" in payload or payload.get("exceededTransferLimit") or "features" not in payload:
        raise ValueError(f"Incomplete GIS response from {layer}.")
    return payload["features"]


def one(features, fields):
    """Allow duplicate service rows that agree on every requested attribute."""
    records = {tuple(feature["attributes"][field] for field in fields) for feature in features}
    return next(iter(records)) if len(records) == 1 else None


def richmond_match(address):
    """Follow the city address ID to the parcel, then intersect its official address point."""
    fields = ("AddressId", "Longitude", "Latitude")
    hits = query(CITY_ADDRESSES, ",".join(fields), where=f"UPPER(AddressLabel) = {sql_text(address.upper())}")
    match = one(hits, fields)
    if match is None:
        return {}
    address_id, lon, lat = match
    point = lon, lat
    # Several apartment addresses may share overlapping parcel polygons.
    links = query(CITY_PARCEL_ADDRESSES, "AllAddressID,PIN",
                  where=f"AllAddressID LIKE {sql_text(address_id + '_%')}", point=point)
    parcel = one([feature for feature in links if feature["attributes"]["AllAddressID"].partition("_")[0] == address_id],
                 ("PIN",))
    if parcel is None or not query(CITY_PARCELS, "PIN", where=f"PIN = {sql_text(parcel[0])}", point=point):
        return {}
    fields = ("OBJECTID", "Name", "Conditional")
    zone = one(query(CITY_ZONING, ",".join(fields), point=point), fields)
    if zone is None:
        return {}
    object_id, district, conditional = zone
    historic = one(query(CITY_HISTORIC, "Name", point=point), ("Name",))
    note = f"If you plan to change the sign or exterior, ask whether the {historic[0]} historic district rules apply." if historic else None
    return {"parcelId": parcel[0], "district": district, "case": None, "historicNote": note,
            "conditional": conditional == "Yes", "addressPoint": list(point),
            "recordSource": query_url(CITY_ZONING, "Name,Ordinance,Conditional", objectIds=int(object_id))}


def hanover_match(address):
    """Use the county address-to-GPIN link even when the parcel's main address is different."""
    number, street, _ = address.upper().split(maxsplit=2)
    where = f"ADDRESS = {sql_text(number)} AND UPPER(Name) = {sql_text(street)}"
    hits = query(COUNTY_LAYERS + "/1", "ADDR_APT,GPIN", where=where, geometry=True)
    hits = [row for row in hits if row["attributes"]["ADDR_APT"].strip().upper() == address.upper()]
    if len(hits) != 1:
        return {}
    feature = hits[0]
    parcel_id = feature["attributes"]["GPIN"]
    point = feature["geometry"]["x"], feature["geometry"]["y"]
    if not query(COUNTY_LAYERS + "/0", "GPIN", where=f"GPIN = {sql_text(parcel_id)}", point=point):
        return {}
    fields = ("OBJECTID", "CLASS", "CASEANNO")
    zone = one(query(COUNTY_LAYERS + "/18", ",".join(fields), point=point), fields)
    if zone is None:
        return {}
    object_id, district, case = zone
    return {"parcelId": parcel_id, "district": district, "case": case, "historicNote": None,
            "conditional": bool(case and "(c)" in case.lower()), "addressPoint": list(point),
            "recordSource": query_url(COUNTY_LAYERS + "/18", "CLASS,PERMIT,CASEANNO", objectIds=int(object_id))}


def describe_use(concept, *, mapped, district, conditional, case):
    if not mapped:
        return "check", "Ask the zoning office to match the address and confirm your use."
    if conditional:
        detail = f"This parcel has conditions from zoning case {case}. Ask for the case and whether your plans fit it." if case else "This parcel has zoning conditions. Ask the zoning office which ones apply to your plans."
        if concept == "bar":
            detail += " Ask how the county classifies the bar."
        return "extra-check", detail
    if concept == "bar":
        if district == "B-1":
            return "extra-check", "B-1 lists indoor restaurants without live entertainment. Ask how the city would classify your cocktail bar and whether your planned hours and entertainment are allowed."
        return "extra-check", "Ask whether the city would classify your business as a restaurant, bar or nightclub. Give them your planned hours and whether you’ll have live entertainment."
    if district == "B-1" and concept in FOOD:
        return "extra-check", "B-1 lists indoor restaurants without live entertainment. Send the city your floor plan and ask whether it fits the rules."
    if district in CITY_DISTRICTS and concept in FOOD:
        return "listed", "The district lists restaurants and cafes. Ask the city about the suite and your setup."
    if district in CITY_DISTRICTS and concept == "salon":
        return "listed", "The district lists beauty salons. Ask the city to confirm the suite."
    return "check", "Ask the zoning office to confirm your use at this address."


def match_listing(lease, concepts):
    """Keep an uncertain match visible without assigning the nearest parcel."""
    county = lease.get("demandMarket") == "Mechanicsville"
    match = (hanover_match if county else richmond_match)(lease["address"])
    district = match.get("district")
    section, page = CITY_DISTRICTS.get(district, (None, None))
    assessments = {concept: describe_use(concept, mapped=bool(match), district=district,
                                         conditional=bool(match.get("conditional")), case=match.get("case"))
                   for concept in concepts}
    return {"jurisdiction": "Hanover County" if county else "City of Richmond", "address": lease["address"],
            "parcelId": match.get("parcelId"), "district": district, "match": "address" if match else "unmatched",
            "source": COUNTY_MAP if county else CITY_MAP, "recordSource": match.get("recordSource"),
            "reviewSource": COUNTY_REVIEW if county else CITY_REVIEW,
            "ordinanceSource": COUNTY_RULES if county else f"{CITY_RULES}#page={page}" if section else None,
            "ordinanceSection": section, "case": match.get("case"), "addressPoint": match.get("addressPoint"),
            "siteNote": match.get("historicNote"),
            "uses": {concept: value[0] for concept, value in assessments.items()},
            "useNotes": {concept: value[1] for concept, value in assessments.items()}}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--checked", type=date.fromisoformat, default=date.today(), help="Local verification date (YYYY-MM-DD)")
    args = parser.parse_args()
    market = json.loads((DATA / "market.json").read_text(encoding="utf-8"))
    study = json.loads((DATA.parent / "study.json").read_text(encoding="utf-8"))
    leases = market["leases"]
    if any(not re.fullmatch(r"[A-Za-z0-9 .-]+", lease["address"]) for lease in leases):
        raise ValueError("Unsupported street address in market snapshot.")
    with ThreadPoolExecutor(max_workers=4) as pool:
        records = list(pool.map(lambda lease: match_listing(lease, study["concepts"]), leases))
    listing_matches = {lease["id"]: record for lease, record in zip(leases, records, strict=True)}
    result = {"checked": args.checked.isoformat(), "listings": listing_matches}
    (DATA / "zoning.json").write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(f"Matched {sum(item['match'] == 'address' for item in records)} of {len(records)} listing addresses.")


if __name__ == "__main__":
    main()
