// Run: node "src/app/(app)/news/rss.check.mjs"
import assert from "node:assert/strict";
import { decode, parseRss } from "./rss.ts";

assert.equal(decode("<![CDATA[Fed &amp; markets]]>"), "Fed & markets");
assert.equal(decode("Stocks&#x2019; rally &#8212; <b>again</b>"), "Stocks’ rally — again");
assert.equal(decode("&unknown; stays"), "&unknown; stays");

const xml = `<rss><channel><title>Feed</title>
<item><title><![CDATA[Oil jumps 3%]]></title><link>https://example.com/a</link><pubDate>Wed, 02 Dec 2026 20:27:30 GMT</pubDate></item>
<item><title>No link</title></item>
<item><title>Bad scheme</title><link>javascript:alert(1)</link></item>
<item><title>Undated</title><link>http://example.com/b</link></item>
</channel></rss>`;
const items = parseRss(xml, "Test");
assert.equal(items.length, 2);
assert.deepEqual(items[0], { title: "Oil jumps 3%", link: "https://example.com/a", source: "Test", date: "2026-12-02T20:27:30.000Z" });
assert.equal(items[1].date, null);
assert.deepEqual(parseRss("not xml", "x"), []);
console.log("rss: all checks passed");
