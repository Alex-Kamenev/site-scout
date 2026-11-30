# Data sources for the pilot

Each source should answer a question a business owner can act on. Start with site eligibility, access, and transaction costs. Add a signal to the score only when its coverage and units are comparable across the shortlist.

| Question | Source | What it can establish |
| --- | --- | --- |
| Is my intended use allowed at this parcel? | [Richmond zoning and parcels](https://rva.gov/index.php/planning-development-review/interactive-mapping-tools) and [Hanover County GIS](https://www.hanovercounty.gov/338/Mapping-Services) | Parcel, zoning district, and published exceptions. Confirm the intended use and any restrictions with the jurisdiction. |
| Has this address hosted a permitted food business? | [Virginia Department of Health](https://www.vdh.virginia.gov/environmental-health/food-safety-in-virginia/) | Dated inspection and permit records where available. An inspection history can inform a visit or build-out review. |
| How many vehicles pass this part of the road? | [VDOT traffic counts](https://www.vdot.virginia.gov/doing-business/technical-guidance-and-support/traffic-operations/traffic-counts/) | Annual average daily vehicles on a matched road segment, with count year and quality. This is a drive-by measure. |
| How many people live in the trade area? | [2020 Census block population](https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/tigerWMS_Census2020/MapServer/10) and [ACS 5-year estimates](https://www.census.gov/programs-surveys/acs/data/data-via-api.html) | Local residents and household context at the published geography. Track survey margins of error separately. |
| Can customers get there without a car? | [GRTC GTFS and schedules](https://www.ridegrtc.com/) and [Amtrak stations](https://www.amtrak.com/virginia/richmond) | Nearby bus service, timetable connectivity, and intercity rail access. Model trips with a stated day, transfer and walking budget. |
| Is local search interest rising? | [Google Trends API alpha](https://developers.google.com/search/apis/trends) | Reproducible programmatic search observations subject to access and supported geography. The current export pipeline works without credentials. |
| Which promotion gets a local response? | [Meta Ads Insights](https://developers.facebook.com/docs/marketing-api/insights/) and [TikTok Creative Center](https://ads.tiktok.com/resources/help/article/how-to-use-trends) | Authorized campaign impressions and actions, or regional creative ideas. Keep campaign analytics separate from storefront scores until validated. |
| Which spaces are available and what do they actually cost? | Broker-provided feeds or licensed commercial data | Current asks, permitted uses, fee terms, and availability. Check redistribution and refresh rights. [LoopNet terms](https://www.loopnet.com/solutions/LoopNetTerms-of-Use) restrict unapproved extraction. |

Prefer documented APIs and bulk downloads. Use permissioned crawling only where the publisher allows collection and reuse. Ingest offline, preserve source URL, retrieval date, units, geography, and rights, and reject invalid records before publishing a release. Link to the original when the source grants viewing access only. Keep known missing values visible.

## Sales and costs

| Question | Source or calculation |
| --- | --- |
| What do similar employers sell in this market? | Use the [Economic Census](https://www.census.gov/data/developers/data-sets/economic-census.2022.html) for published industry sales, payroll, and establishment counts. Check coverage and suppression before showing an average. |
| What might staffing cost? | Use [BLS QCEW](https://www.bls.gov/cew/overview.htm) as a local industry benchmark, then use actual wages, hours, payroll taxes, and benefits in the forecast. |
| Is the industry adding or losing businesses? | Use [Census Business Dynamics Statistics](https://www.census.gov/programs-surveys/bds/data.Datasets.html) for openings and closures at the published geography and industry. Local categories can be broader than the user's concept. |
| What does the site need to sell each month? | Divide fixed cash costs, including rent and any loan payments, by the contribution per sale. Compare the required daily sales with a slow, expected, and busy sales scenario. Keep one-time build-out costs and working capital separate. [SBA break-even calculator](https://www.sba.gov/business-guide/plan-your-business/calculate-your-startup-costs/break-even-point) |

Before committing to a location, compare all-in occupancy costs, build-out quotes, the permitting timeline, and expected cash after debt payments. Historical business counts and market averages are context for those assumptions.

## Neighborhoods and local taxes

For a storefront profile, start with an address-to-tract join. Use the 2020–2024 American Community Survey for resident and age counts, household income brackets, and median household income. Show each estimate with its margin of error. Compute population density from residents divided by land square miles for the same geography and year. A tract describes the area containing the address. Use the travel analysis to describe who can reach it. Use population and income summaries to frame what to test without assigning traits to individuals or adding protected characteristics to the storefront rank. [ACS age and population](https://api.census.gov/data/2024/acs/acs5/groups/B01001.html) · [Household income brackets](https://api.census.gov/data/2024/acs/acs5/groups/B19001.html) · [Median household income](https://api.census.gov/data/2024/acs/acs5/groups/B19013.html) · [Census land area](https://api.census.gov/data/2024/geoinfo/groups/GEOINFO.html)

Tax treatment follows the parcel's jurisdiction and the business activity. Virginia lists a 6% general retail sales-tax rate in Richmond and Hanover. Richmond adds a 7.5% meals tax on qualifying food and beverage sales. Hanover's FY27 budget lists no county meals tax. Business license and equipment taxes should be captured separately as applicable. Track taxes collected from customers separately from business revenue. [Virginia sales tax](https://www.tax.virginia.gov/retail-sales-and-use-tax) · [Richmond meals tax](https://www.rva.gov/finance/meals-tax) · [Hanover FY27 budget](https://www.hanovercounty.gov/DocumentCenter/View/15651/Section-2---Overview-FY27-Adopted-PDF)

## Financing and lender introductions

SBA 7(a) startups generally need at least 10% of total project costs in eligible equity. A founder may be able to cover the requirement without using personal savings if the lender accepts documented outside sources such as a qualifying gift, grant, or equity investor. Ask the lender how it treats each source and what guarantees it requires. SBA 504 generally calls for 10%, 15% for a new business or limited-purpose property, and 20% when both apply. [SBA lending manual](https://legacy.sba.gov/document/sop-50-10-lender-development-company-loan-programs) · [504 borrower contributions](https://www.ecfr.gov/current/title-13/chapter-I/part-120/section-120.910)

Use [SBA's public loan data](https://data.sba.gov/dataset/7a-504-foia) to see the sizes and types of past approvals. Those records cover approved loans and cannot establish approval odds.

For a lender introduction, start with an opt-in link to the lender. Any paid model needs a written agreement and a clear fee disclosure. SBA 7(a) and 504 rules require disclosure of agent fees and prohibit fees payable only when the loan is approved or closed. Virginia separately regulates brokers arranging sales-based financing. Have the lender and counsel verify the specific product and agreement before collecting leads or fees. [SBA lending manual](https://legacy.sba.gov/document/sop-50-10-lender-development-company-loan-programs) · [SBA Form 159](https://legacy.sba.gov/document/sba-form-159-fee-disclosure-compensation-agreement) · [Virginia sales-based financing law](https://law.lis.virginia.gov/vacodefull/title6.2/chapter22.1/)
