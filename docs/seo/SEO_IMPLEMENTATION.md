# SEO implementation

- Static HTML for every page; content reads without JavaScript.
- Unique title and description, canonical URL on `https://data.tetratrack.top`, Open Graph and Twitter summary tags.
- JSON-LD: WebSite (home), WebApplication (generator), TechArticle and BreadcrumbList (guides). No ratings, reviews, people or usage numbers.
- `sitemap.xml`, `robots.txt`, `ads.txt` (no sellers), `404.html` with noindex.
- Internal links between guides, formats and legal pages; related guides on each article.
- Content pages load no JavaScript, Python or Pyodide in a production build; styles are one CSS file.
- Lab measurement on the local server (Chrome): LCP under 0.3 s, CLS 0 on sampled content pages. Field data and real network timings do not exist yet.

Not done: social preview image, Search Console setup (after deployment: verify the domain and submit the sitemap).
