/**
 * GSG Marketing Report — Meta API Proxy (Cloudflare Worker) v4
 * ------------------------------------------------------------------
 * ใหม่ใน v4:
 *  - ไล่หารูปครีเอทีฟตามประเภทโฆษณา (image ads / promoted post / carousel /
 *    dynamic creative / video) เพราะ Meta เก็บรูปคนละฟิลด์ตามชนิดแอด
 *  - join image_hash → permanent_url จาก /adimages (ลิงก์ถาวร ไม่หมดอายุ)
 *  - เพิ่ม /img?client=x&ad=<adId> ให้ Worker ดึงรูปมาส่งต่อเอง
 *    แก้ปัญหา URL หมดอายุ + CORS + hotlink และไม่ต้องส่ง token ให้เบราว์เซอร์
 *
 * ===== ตัวแปรใน Worker =====
 *  META_TOKEN     (Secret) = Access Token สิทธิ์ ads_read        → ใช้ดึงข้อมูลโฆษณา (ใช้ร่วมกันได้ทุก client
 *                            ถ้าอยู่ Business Manager เดียวกันและมีสิทธิ์ครบ)
 *  PAGE_TOKENS    (Secret) = Page Access Token ต่อ client แบบ JSON map — 1 คีย์ต่อ 1 ลูกค้า/เพจ
 *                            เอาแต่ละ token มาจาก /me/accounts?fields=name,access_token (ของเพจนั้นๆ)
 *                            (จำเป็นสำหรับโฆษณาแบบ Promoted post — User Token ใช้ไม่ได้)
 *                            ตัวอย่าง: {"wanthara":"<page token ของ wanthara>","orx_coconut":"<page token ของ orx_coconut>"}
 *  ALLOWED_ORIGIN (Text)   = https://gw-report.pages.dev   ← ห้ามมี / ต่อท้าย (path เช่น /spa, /coconut ใช้ origin เดียวกันได้เลย)
 *                            ใส่ได้หลายค่า คั่นด้วย comma: https://gw-report.pages.dev,https://gw-reports.pages.dev
 *  ACCOUNTS       (Text)   = {"wanthara":"2002311060414023","orx_coconut":"<ad account id ของ orx_coconut>"}
 *  PAGE_IDS       (Text, ไม่บังคับ) = {"wanthara":"<page id>","orx_coconut":"<page id>"}
 *                            ใส่ตรงๆ ถ้ารู้ page id อยู่แล้ว (ดูได้จาก การตั้งค่าเพจ > เกี่ยวกับ) แม่นยำกว่าและเร็วกว่า
 *                            การให้ worker เดาจาก PAGE_TOKENS ผ่าน /me เอง — ใช้กรองแอดที่บัญชีเดียวกันแต่โพสต์
 *                            มาจากเพจอื่นออกจากหน้า "คอนเทนต์"/"การยิงแอด" ถ้าไม่ตั้งไว้จะ fallback ไปเดาจาก /me แทน
 *  password       (Secret) = รหัสผ่านสำหรับหน้า /home (เอกสารวิธีสร้าง dashboard ลูกค้าใหม่)
 *
 * ===== Endpoints =====
 *  /clients
 *  /home?password=x                → เอกสารวิธีสร้าง dashboard ลูกค้าใหม่ (ต้องใส่รหัสถูกถึงจะได้เนื้อหากลับมา)
 *  /insights?client=x&days=90      → รายวัน (กราฟ)
 *  /ads?client=x&days=90           → ระดับ ad + adset + campaign + ครีเอทีฟ
 *  /all?client=x&days=90           → รวมทั้งสองอย่าง
 *  /img?client=x&ad=<adId>         → รูปพรีวิวของแอดนั้น (ส่งเป็นไฟล์รูป)
 */

const V = "v19.0";

/* เนื้อหาเอกสารหน้า /home — คืนออกไปให้ frontend เฉพาะตอนใส่รหัสผ่านถูกเท่านั้น (ดู path === "/home" ด้านล่าง) */
const HOME_DOC_HTML = `
<h3 style="margin-bottom:12px;">วิธีสร้าง Website Dashboard ให้ลูกค้าใหม่</h3>
<ol>
  <li>เข้า Facebook Business Portfolio ชื่อ <b>Growth Syndicate Global</b> (Id = <code>1693082481925876</code>)</li>
  <li>ทำ access ของ <b>Ad account</b>, <b>Facebook Page</b>, <b>IG</b> ของลูกค้าที่ต้องการ ให้เข้ามาอยู่ใต้ Business Portfolio นี้</li>
  <li>ไปที่ <b>System users</b> เลือกอันที่ชื่อว่า <b>Web-Report</b> แล้วกดปุ่ม <b>⋯</b> (3 จุด) → <b>Assign assets</b> แล้วเพิ่ม Assets ที่ต้องการเข้าไป (บัญชีโฆษณา ไอจีและเพจ) โดยให้สิทธิ์ทั้งหมด</li>
  <li>นำ Access Token นี้ (ตัวเดียวกับ Secret <code>META_TOKEN</code> ที่ตั้งไว้ใน Worker)
    <br/>
    <code id="tokenMasked" style="word-break:break-all;">__TOKEN_MASKED__</code>
    <button type="button" onclick="window.revealToken && window.revealToken(this)" style="margin-left:8px;cursor:pointer;">แสดง token เต็ม</button>
    <br/>
    ไปใส่ที่หน้า <a href="https://developers.facebook.com/tools/explorer/" target="_blank" rel="noopener">Graph API Explorer</a> ช่องป้อนข้อมูลชื่อ <b>Access Token</b>
    <ul>
      <li>เลือก <b>User or Page</b> เป็นเพจที่ต้องการ</li>
      <li>คลิกสัญลักษณ์ ⚠️ จะมีข้อมูล Page id ขึ้นมา</li>
      <li>นำเลข Page id ตามด้วย <code>?fields=name,access_token</code> ไปใส่ในช่องป้อนข้อมูลชื่อ <b>Graph API Explorer</b> แล้วกด Enter ตัวอย่างเช่น<br/>
        <code>1234567890?fields=name,access_token</code></li>
      <li>จะได้ <b>access_token</b> ยาวๆ ("EAAWLW2OSfWABS...") กลับมา</li>
    </ul>
  </li>
  <li>รวบรวมข้อมูลให้ครบ 3 อย่าง: <b>ad account id</b>, <b>page id</b>, <b>page access token</b></li>
  <li>เข้าเว็บไซต์ <a href="https://cloudflare.com" target="_blank" rel="noopener">cloudflare.com</a>
    ด้วย Google login (<code>growthsyndicate789@gmail.com</code>)
    <ul>
      <li>หาเมนูซ้ายมือชื่อ <b>Compute</b> เลือก <b>Workers &amp; Pages</b> → <b>report-backend</b> → <b>Settings</b></li>
      <li>ใต้หัวข้อ <b>Variables and secrets</b> กดปุ่มดินสอ (แก้ไข)</li>
      <li>นำ <b>ad account id</b> ไปเพิ่มใน <code>ACCOUNTS</code>, <b>page id</b> ไปเพิ่มใน <code>PAGE_IDS</code>,
        <b>page access token</b> ไปเพิ่มใน <code>PAGE_TOKENS</code></li>
      <li class="warn">⚠️ ระวังต้องตั้งชื่อ key (client id) ให้เหมือนกันทั้ง 3 ตัวแปร ไม่งั้นจะจับคู่กันไม่ถูก</li>
    </ul>
  </li>
  <li>เข้าถึงโค้ดโปรเจกต์ (ทำครั้งเดียวต่อคน ข้ามได้ถ้าเคยทำแล้ว)
    <ul>
      <li>ขอให้แอดมินเพิ่มเราเป็น collaborator ที่ <a href="https://github.com/growthsyndicate789-sudo/web-report" target="_blank" rel="noopener">github.com/growthsyndicate789-sudo/web-report</a> (สิทธิ์ <b>Write</b>)</li>
      <li>รับคำเชิญใน GitHub แล้วโหลดโค้ดลงเครื่องครั้งแรกด้วยคำสั่ง (รันในเทอร์มินัล)<br/>
        <code>git clone https://github.com/growthsyndicate789-sudo/web-report.git</code></li>
    </ul>
  </li>
  <li>ให้ <b>Claude Code</b> สร้างหน้า dashboard ให้อัตโนมัติ
    <ul>
      <li>เปิด Claude Code ในโฟลเดอร์ <code>web-report</code> ที่โหลดมา แล้วพิมพ์ (แก้ชื่อ/client id ให้ตรงกับลูกค้าจริง — ใช้ client id เดียวกับที่ตั้งไว้ใน <code>ACCOUNTS</code>/<code>PAGE_IDS</code>/<code>PAGE_TOKENS</code> ด้านบน)<br/>
        <code style="display:block;margin-top:6px;padding:8px;background:#04150E;border-radius:6px;">"เพิ่มลูกค้าใหม่ชื่อ [ชื่อแบรนด์ลูกค้า] client_id คือ [xxx] — ตั้งค่าใน Cloudflare Variables เรียบร้อยแล้ว ช่วยสร้างหน้า dashboard ให้หน่อย แล้ว commit push ขึ้น GitHub ให้ด้วย"</code></li>
      <li>Claude Code จะสร้างไฟล์หน้าเว็บให้เองตาม pattern เดียวกับลูกค้ารายอื่น (อ่านวิธีทำจากไฟล์ <code>AGENTS.md</code> ในโปรเจกต์) แล้ว push ขึ้น GitHub ให้ทันที</li>
      <li>เว็บจะขึ้นให้อัตโนมัติภายในไม่กี่นาทีหลัง push (Cloudflare Pages ต่อกับ GitHub ไว้แล้ว ไม่ต้องอัปโหลดไฟล์เองอีก)</li>
      <li class="warn">⚠️ ถ้ารู้ <b>AOV</b> (ยอดขายเฉลี่ยต่อลูกค้า 1 ราย) ของลูกค้ารายนี้แล้ว บอก Claude Code ไปในประโยคเดียวกันด้วย ไม่งั้นจะใส่เป็นค่าประมาณไปก่อน</li>
    </ul>
  </li>
</ol>
`;

export default {
  async fetch(request, env) {
    // ALLOWED_ORIGIN รองรับหลายค่า คั่นด้วย comma เช่น
    // https://gw-report.pages.dev,https://gw-reports.pages.dev
    // จะเลือกตอบกลับด้วย origin ที่ตรงกับคนที่เรียกมา (CORS header ใส่ได้ทีละค่าเท่านั้น)
    const allowedList = (env.ALLOWED_ORIGIN || "*")
      .split(",")
      .map((s) => s.trim().replace(/\/+$/, ""))
      .filter(Boolean);
    const reqOrigin = (request.headers.get("Origin") || "").replace(/\/+$/, "");
    const origin = allowedList.includes("*")
      ? "*"
      : allowedList.includes(reqOrigin)
        ? reqOrigin
        : allowedList[0] || "*"; // ไม่ match → ส่งค่าแรก (เบราว์เซอร์จะ block เองตามเดิม)
    const cors = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "86400",
      "Vary": "Origin", // สำคัญเมื่อ allow หลาย origin — กัน cache เสิร์ฟ header ผิด origin
    };
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

    const json = (d, s = 200) =>
      new Response(JSON.stringify(d, null, 2), {
        status: s,
        headers: { "Content-Type": "application/json; charset=utf-8", ...cors },
      });

    const url = new URL(request.url);
    const accounts = safeParse(env.ACCOUNTS) || {};
    const pageTokens = safeParse(env.PAGE_TOKENS) || {};
    // ทางเลือก: ใส่ Page ID ตรงๆ แทนการเดาจาก token ผ่าน /me (เผื่อ /me ใช้ไม่ได้กับบางเคส/token บางแบบ)
    // Variables and secrets (Text) ชื่อ PAGE_IDS = {"wanthara":"<page id>","orx_coconut":"<page id>"}
    const pageIds = safeParse(env.PAGE_IDS) || {};
    const path = url.pathname;

    if (path === "/clients") return json({ clients: Object.keys(accounts) });

    /* ---------------- /home : เอกสารวิธีสร้าง dashboard ลูกค้าใหม่ (ล็อกด้วยรหัสผ่าน) ---------------- */
    if (path === "/home") {
      const real = env.password;
      if (!real) return json({ error: "ยังไม่ได้ตั้ง Secret ชื่อ password" }, 500);
      const provided = url.searchParams.get("password") || "";
      if (provided !== real) return json({ error: "รหัสผ่านไม่ถูกต้อง" }, 401);
      const token = env.META_TOKEN || "";
      const masked = token ? `${token.slice(0, 8)}...${token.slice(-6)}` : "(ยังไม่ได้ตั้ง Secret META_TOKEN)";
      const content = HOME_DOC_HTML.replace("__TOKEN_MASKED__", masked);
      return json({ ok: true, content });
    }

    /* ---------------- /home/token : คืน META_TOKEN เต็มๆ ให้ปุ่ม "แสดง token เต็ม" กดดึงตอนคลิกเท่านั้น ---------------- */
    if (path === "/home/token") {
      const real = env.password;
      if (!real) return json({ error: "ยังไม่ได้ตั้ง Secret ชื่อ password" }, 500);
      const provided = url.searchParams.get("password") || "";
      if (provided !== real) return json({ error: "รหัสผ่านไม่ถูกต้อง" }, 401);
      return json({ ok: true, token: env.META_TOKEN || "" });
    }

    const client = url.searchParams.get("client");
    const accountId = accounts[client];
    const acctNorm = accountId ? String(accountId).replace(/^act_/, "") : null; // ไว้เทียบกับ account_id ที่ Meta คืนมา กันดึงรูป/ข้อมูลข้ามบัญชี
    const pageToken = pageTokens[client]; // Page Access Token ของลูกค้ารายนี้ (อาจไม่มีก็ได้ ถ้าไม่ได้ยิงแบบ Promoted post)

    /* ---------------- /debug : ดูว่าครีเอทีฟมีอะไรบ้าง ---------------- */
    if (path === "/debug") {
      if (!accountId) return json({ error: "unknown client" }, 400);
      const adId = url.searchParams.get("ad");
      if (!adId) return json({ error: "ใส่ ?ad=<adId> ด้วยครับ" }, 400);
      const fields =
        "name,creative{id,object_type,effective_object_story_id,object_story_id,thumbnail_url," +
        "image_url,image_hash,body,title,asset_feed_spec,object_story_spec}";
      const r = await fetch(
        `https://graph.facebook.com/${V}/${adId}?${new URLSearchParams({ fields, access_token: env.META_TOKEN })}`
      );
      const raw = await r.json();
      const out = { rawCreative: raw };
      const postId = raw.creative && (raw.creative.effective_object_story_id || raw.creative.object_story_id);
      if (postId) {
        const pt = pageToken || env.META_TOKEN;
        const pr = await fetch(
          `https://graph.facebook.com/${V}/${postId}?${new URLSearchParams({
            fields: "full_picture,picture,message,attachments{media,type,target,url}",
            access_token: pt,
          })}`
        );
        out.postId = postId;
        out.usingPageToken = !!pageToken;
        out.postFetch = await pr.json(); // error code 10 = ยังใช้ User Token อยู่ ต้องตั้ง PAGE_TOKENS[client]
      }
      out.resolvedImage = await resolveAdImage(adId, env.META_TOKEN, pageToken, acctNorm);
      return json(out);
    }

    /* ---------------- /img : ส่งรูปพรีวิว ---------------- */
    if (path === "/img") {
      if (!accountId) return new Response("unknown client", { status: 400, headers: cors });
      const adId = url.searchParams.get("ad");
      if (!adId) return new Response("missing ad", { status: 400, headers: cors });
      try {
        // ad account เดียวอาจมีโฆษณาของ "เพจ" อื่นปนอยู่ (ยืนยันแล้วว่ามีจริง ในบัญชีเดียวกัน คนละเพจ)
        // ต้องหา pageId ของ client นี้มาเทียบด้วย ไม่ใช่แค่เช็ค account_id เฉยๆ
        const expectedPageId = await resolvePageId(client, pageTokens, pageIds);
        const src = await resolveAdImage(adId, env.META_TOKEN, pageToken, acctNorm, expectedPageId);
        if (!src) return placeholder(cors);
        let img = await fetch(src, { cf: { cacheTtl: 86400, cacheEverything: true } });
        // ถ้าเป็น URL ที่เราขยายขนาดเอง แล้ว CDN ปฏิเสธ (ลายเซ็นไม่ตรง) → ถอยกลับไปใช้ตัวเดิม
        if (!img.ok && src !== restoreThumb(src)) {
          img = await fetch(restoreThumb(src), { cf: { cacheTtl: 86400, cacheEverything: true } });
        }
        if (!img.ok) return placeholder(cors);
        return new Response(img.body, {
          headers: {
            "Content-Type": img.headers.get("Content-Type") || "image/jpeg",
            "Cache-Control": "public, max-age=86400",
            ...cors,
          },
        });
      } catch {
        return placeholder(cors);
      }
    }

    /* ---------------- data endpoints ---------------- */
    if (path === "/insights" || path === "/ads" || path === "/all") {
      if (!env.META_TOKEN) return json({ error: "ยังไม่ได้ตั้ง Secret ชื่อ META_TOKEN" }, 500);
      if (!accountId) return json({ error: `ไม่รู้จักลูกค้า "${client}"`, available: Object.keys(accounts) }, 400);

      const days = parseInt(url.searchParams.get("days") || "90", 10);
      let since = url.searchParams.get("since"); // YYYY-MM-DD
      const until = url.searchParams.get("until"); // YYYY-MM-DD
      const acct = String(accountId).replace(/^act_/, "");
      const token = env.META_TOKEN;

      // กันชน error (#3018) "start date cannot be beyond 37 months" — ถ้า since ที่ส่งมา
      // (จาก frontend หรือเรียกตรงๆ) ย้อนไปไกลเกินเพดานจริงของ Meta ให้เลื่อน since มาที่ 36
      // เดือนก่อนหน้านี้แทน (เผื่อ margin 1 เดือนจากเพดาน 37 เพื่อกัน off-by-one)
      if (since) {
        const minD = new Date();
        minD.setUTCMonth(minD.getUTCMonth() - 36);
        const minStr = minD.toISOString().slice(0, 10);
        if (since < minStr) since = minStr;
      }

      // ถ้าส่ง since/until มา → ใช้ time_range (เลือกช่วงเองได้อิสระ)
      // ถ้าไม่ส่ง → ใช้ date_preset ตามเดิม (ย้อนหลัง 7/30/90 วัน)
      const useRange = !!(since && until);
      const period = useRange
        ? { time_range: JSON.stringify({ since, until }) }
        : { date_preset: days <= 7 ? "last_7d" : days <= 30 ? "last_30d" : "last_90d" };

      // ช่วงเวลายาวมาก (เช่น preset "สูงสุด" ที่อาจยาวเป็นปี) ถ้าขอเป็นรายวัน (time_increment=1)
      // จะได้แถวเยอะมาก เสี่ยงชน Data Per Call Limit ของ Meta (error_code 100) หรือช้า/timeout
      // → ถ้าช่วงเกิน ~400 วัน ให้รวมเป็นรายสัปดาห์แทน
      const spanDays = useRange ? Math.round((new Date(until) - new Date(since)) / 86400000) + 1 : null;
      const dailyIncrement = spanDays && spanDays > 400 ? "7" : "1";

      // fresh=1 (จากปุ่มรีเฟรชบนหน้าเว็บ) → ข้าม cache รายวัน ยิง Meta สดทันที
      // ใช้ ttl 60 วิแทน 0 เพื่อกันกดรัวจากหลายเครื่องพร้อมกัน (ฝั่งปุ่มก็จำกัด 1 ครั้ง/นาที อยู่แล้ว)
      const ttl = url.searchParams.get("fresh") === "1" ? 60 : 86400;

      try {
        const out = {
          client,
          accountId: acct, // เผื่อ debug: ให้เทียบกับ act=xxxx ใน URL ของ Ads Manager ได้ตรงๆ ว่าคนละบัญชีกันหรือเปล่า
          period: useRange ? `${since} → ${until}` : period.date_preset,
          fetchedAt: new Date().toISOString(),
        };

        if (path === "/insights" || path === "/all") {
          // curSince/prevUntil (ไม่บังคับ): ขอบเขตของ "ช่วงปัจจุบัน" กับ "ช่วงก่อนหน้า" ภายใน since..until ก้อนใหญ่
          // ใช้ขอ "ยอดรวมทั้งช่วง" จาก Meta ตรงๆ (ไม่แบ่งวัน) — จำเป็นสำหรับ reach/frequency เพราะเป็น unique metric
          // เอารายวันมาบวกกันเองไม่ได้ (คนเดียวกันเห็นแอดหลายวันจะถูกนับซ้ำ) ค่าจะสูงเกินจริงและไม่ตรง Ads Manager
          const curSince = url.searchParams.get("curSince");
          const prevUntilQ = url.searchParams.get("prevUntil");
          const totalsFields = "spend,reach,impressions,clicks,ctr,cpc,frequency,actions";
          const wantTotals = useRange && curSince;

          // ตัดข้อมูลของ "เพจอื่น" ที่วิ่งปนอยู่ในบัญชีเดียวกันออกทั้งหมด (เช่น HÓB ปนกับ ORX):
          // หา ad id ทุกตัวของเพจ client นี้ (อิง PAGE_IDS) แล้วส่งเป็น filtering ให้ Meta
          // → Meta คำนวณยอดรวมเฉพาะแอดกลุ่มนี้ให้เอง รวมถึง reach แบบ dedup ที่ถูกต้อง
          //   ตรงกับ breakdown "Page name" ใน Ads Manager
          const adIds = await clientAdIds(acct, token, ttl, client, pageTokens, pageIds);
          out.filteredAdCount = adIds ? adIds.length : null; // เผื่อ debug
          if (adIds && adIds.length === 0) {
            // รู้เพจแต่ไม่มีแอดของเพจนี้เลย → คืนค่าว่าง อย่าปล่อยข้อมูลเพจอื่นหลุดออกไป
            out.data = [];
            if (wantTotals) out.totals = { cur: null, prev: null };
          } else {
          // ถ้าแอดเยอะเกิน 500 ตัว filtering IN อาจยาวเกินที่ Meta รับ → ถอยไปแบบไม่กรอง (พฤติกรรมเดิม) ดีกว่า error ทั้งหน้า
          const filt = adIds && adIds.length <= 500
            ? { filtering: JSON.stringify([{ field: "ad.id", operator: "IN", value: adIds }]) }
            : {};
          const [d, acctInfo, curTot, prevTot] = await Promise.all([
            insights(acct, token, {
              level: "account",
              time_increment: dailyIncrement,
              ...period,
              ...filt,
              fields: "spend,reach,impressions,clicks,ctr,cpc,frequency,actions",
            }, ttl),
            accountInfo(acct, token), // เผื่อ debug: currency/timezone ของบัญชี เทียบกับที่เห็นใน Ads Manager
            wantTotals
              ? insights(acct, token, { level: "account", time_range: JSON.stringify({ since: curSince, until }), ...filt, fields: totalsFields }, ttl)
              : Promise.resolve(null),
            wantTotals && prevUntilQ && prevUntilQ >= since
              ? insights(acct, token, { level: "account", time_range: JSON.stringify({ since, until: prevUntilQ }), ...filt, fields: totalsFields }, ttl)
              : Promise.resolve(null),
          ]);
          if (d.error) return json({ error: d.error.message, code: d.error.code }, 502);
          out.data = (d.data || []).map(mapDay).sort((a, b) => a.date.localeCompare(b.date));
          out.accountInfo = acctInfo; // { currency, timezone_name, account_status } หรือ error ถ้าดึงไม่ได้
          if (wantTotals) {
            out.totals = {
              cur: curTot && curTot.data && curTot.data[0] ? mapTotal(curTot.data[0]) : null,
              prev: prevTot && prevTot.data && prevTot.data[0] ? mapTotal(prevTot.data[0]) : null,
            };
          }
          }
        }

        if (path === "/ads" || path === "/all") {
          const [ins, meta, images, pageId] = await Promise.all([
            insights(acct, token, {
              level: "ad",
              ...period,
              fields:
                "ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,objective," +
                "spend,reach,impressions,clicks,ctr,cpc,actions",
            }, ttl),
            adCreatives(acct, token, ttl),
            adImages(acct, token),
            resolvePageId(client, pageTokens, pageIds), // เพจของ client นี้ — ใช้กรองโพสต์เพจอื่นที่ปนอยู่ในบัญชีเดียวกันออก
          ]);
          if (ins.error) return json({ error: ins.error.message, code: ins.error.code }, 502);

          const hashToUrl = {};
          (images.data || []).forEach((im) => {
            if (im.hash) hashToUrl[im.hash] = im.permanent_url || im.url || null;
          });

          const creatives = {};
          (meta.data || []).forEach((a) => {
            const c = a.creative || {};
            creatives[a.id] = {
              postId: c.effective_object_story_id || c.object_story_id || null,
              body: pickBody(c),
              image: pickImage(c, hashToUrl),   // อาจเป็น null ถ้าหาไม่เจอ
              status: a.effective_status || null,
              type: c.object_type || null,
            };
          });

          const base = `${url.origin}/img?client=${encodeURIComponent(client)}&ad=`;
          // ad account เดียวอาจมีแคมเปญของ "เพจ" อื่นปนอยู่ (เช่น account ที่ใช้ร่วมกันหลายแบรนด์)
          // ถ้ารู้ pageId ของ client นี้ ให้ตัดแอดที่โพสต์มาจากเพจอื่นออก แบ่งเป็น 2 กรณี:
          //  1) เจอ creative ของ ad นี้ แต่ postId ไม่ตรงเพจ → ตัดออกแน่นอน
          //  2) เจอ creative แต่ไม่มี postId เลย (เช่น dynamic creative ไม่มีโพสต์อ้างอิง) → เก็บไว้ กันกรองเกิน
          //  3) หา creative ของ ad นี้ไม่เจอเลยใน adCreatives() (เช่น ad ถูกลบ/archived ไปแล้ว แต่ insights
          //     ยังมีประวัติการใช้จ่ายอยู่) → ตัดออก เพราะพิสูจน์เพจไม่ได้เลยแม้แต่น้อย เจอจริงว่าเป็นแคมเปญทดสอบ/ขยะที่ไม่ควรโชว์
          const adsData = pageId
            ? (ins.data || []).filter((d) => {
                const cr = creatives[d.ad_id];
                if (!cr) return false; // ไม่มีข้อมูล creative เลย (ad ถูกลบ/archived) — ตัดออก
                if (!cr.postId) return true; // มี creative แต่ไม่มีโพสต์อ้างอิง — เก็บไว้
                return cr.postId.split("_")[0] === pageId;
              })
            : ins.data || [];
          const ads = adsData.map((d) => mapAd(d, creatives[d.ad_id], base));
          out.ads = ads.sort((a, b) => b.spend - a.spend);
          out.filteredByPageId = pageId || null; // เผื่อ debug ว่ากรองด้วยเพจไหน
          out.adsets = rollup(ads, "adsetId", "adsetName", (a) => ({ campaignName: a.campaignName }));
          out.campaigns = rollup(ads, "campaignId", "campaignName", (a) => ({ objective: a.objective }));
        }

        return json(out);
      } catch (e) {
        return json({ error: "เรียก Meta API ไม่สำเร็จ: " + e.message }, 502);
      }
    }

    return json({
      ok: true,
      service: "GSG Meta API Proxy v4.4 (multi origin CORS)",
      hasMetaToken: !!env.META_TOKEN,
      clientsWithPageToken: Object.keys(pageTokens),
      allowedOrigins: allowedList, // เช็คได้เลยว่า ALLOWED_ORIGIN ที่ตั้งไว้มีค่าอะไรบ้าง
      endpoints: ["/clients", "/all?client=&days=", "/insights?client=&days=", "/ads?client=&days=", "/img?client=&ad=", "/debug?client=&ad="],
    });
  },
};

/* ================= Meta calls ================= */

/** ไล่ตาม pagination (paging.next) ให้เอง ใช้ร่วมกันทุกจุดที่ดึงลิสต์จาก Meta
 *  กัน Meta ตัดข้อมูลเงียบๆ ตอนบัญชีมีของเยอะเกิน 1 หน้า (เช่น ads เกิน 200 ตัว, ช่วงเวลายาวเกิน 500 แถว)
 *  — บั๊กที่เจอจริง: ad account มีแอดเกิน limit ของ adCreatives (200) ทำให้บาง ad ไม่มีข้อมูล postId
 *    เลยหลุดผ่าน filter กรองเพจอื่นไปได้ เพราะ "หา postId ไม่ได้ = เก็บไว้ก่อน" */
async function fetchPaged(initialUrl, cacheTtl) {
  let url = initialUrl;
  let data = [];
  let guard = 0;
  try {
    while (url && guard < 20) {
      const r = await fetch(url, { cf: { cacheTtl, cacheEverything: true } });
      const j = await r.json();
      if (j.error) return data.length ? { data } : j; // ถ้าพังตั้งแต่หน้าแรกให้คืน error เดิม ถ้าพังหลังจากได้บ้างแล้วคืนเท่าที่มี
      data = data.concat(j.data || []);
      url = j.paging && j.paging.next ? j.paging.next : null;
      guard++;
    }
  } catch {
    // เอาเท่าที่ดึงมาได้ก่อนพัง ดีกว่าไม่มีอะไรเลย
  }
  return { data };
}

async function insights(acct, token, params, ttl = 86400) {
  const qs = new URLSearchParams({ ...params, limit: "500", access_token: token });
  // cache 24 ชม. (ค่าเริ่มต้น) — URL มี until=เมื่อวาน ซึ่งเปลี่ยนเองตอนข้ามวัน ทำให้ยิง Meta จริงแค่ครั้งแรกของวัน
  // ttl สั้นลงได้เมื่อ user กดรีเฟรชเอง (fresh=1 → 60 วิ)
  return fetchPaged(`https://graph.facebook.com/${V}/act_${acct}/insights?${qs}`, ttl);
}

/** ข้อมูลบัญชีโฆษณา (currency/timezone) — ใช้ debug เวลาตัวเลขไม่ตรงกับ Ads Manager
 *  (เช่น currency ไม่ตรง หรือ timezone ไม่ตรง ทำให้ขอบเขตวันเหลื่อมกัน) */
async function accountInfo(acct, token) {
  const qs = new URLSearchParams({ fields: "currency,timezone_name,account_status,name", access_token: token });
  const r = await fetch(`https://graph.facebook.com/${V}/act_${acct}?${qs}`);
  return r.json().catch(() => null);
}

/** หา Page ID ของ client — ใช้ค่าที่ตั้งตรงๆ ใน PAGE_IDS ก่อน (ถ้ามี) เพราะแม่นยำและไม่ต้องยิง API เพิ่ม
 *  ถ้าไม่ได้ตั้งไว้ ค่อย fallback ไปเดาจาก PAGE_TOKENS ผ่าน /me */
async function resolvePageId(client, pageTokens, pageIds) {
  if (pageIds && pageIds[client]) return String(pageIds[client]);
  return pageIdOf(pageTokens[client]);
}

/** ดึง id + postId ของ "ทุกแอด" ในบัญชี รวมที่ถูกลบ/archived แล้วด้วย
 *  (act/ads ปกติไม่คืนแอดที่ลบ — แต่ Ads Manager นับยอดแอดที่ลบรวมใน breakdown ต่อเพจ
 *  เลยต้องขอแบบระบุทุกสถานะ ไม่งั้นยอดจะขาดส่วนของแอดทดสอบเก่าที่ลบไปแล้ว) */
async function adIdsAllStatuses(acct, token, ttl) {
  const qs = new URLSearchParams({
    fields: "id,creative{effective_object_story_id,object_story_id}",
    filtering: JSON.stringify([{ field: "effective_status", operator: "IN",
      value: ["ACTIVE","PAUSED","PENDING_REVIEW","DISAPPROVED","PREAPPROVED","PENDING_BILLING_INFO",
        "CAMPAIGN_PAUSED","ARCHIVED","ADSET_PAUSED","IN_PROCESS","WITH_ISSUES","DELETED"] }]),
    limit: "500",
    access_token: token,
  });
  return fetchPaged(`https://graph.facebook.com/${V}/act_${acct}/ads?${qs}`, ttl);
}

/** รายชื่อ ad id ทั้งหมดที่เป็นของเพจ client นี้ (ดูจาก postId ของครีเอทีฟ เทียบกับ PAGE_IDS)
 *  ใช้ส่งเป็น filtering ให้ insights ระดับบัญชี เพื่อตัดข้อมูลเพจอื่นที่ปนในบัญชีเดียวกันออกทั้งหมด
 *  กติกา: postId ตรงเพจ = ของ client / มีครีเอทีฟแต่ไม่มีโพสต์อ้างอิง (dynamic creative) = ของ client
 *  / ไม่เหลือข้อมูลครีเอทีฟเลย = ระบุเพจไม่ได้ ตัดออก (กันแอดเพจอื่นที่ลบแล้วเล็ดลอดเข้ามา)
 *  คืน null ถ้าไม่รู้เพจของ client (จะไม่กรอง — พฤติกรรมเดิม) */
async function clientAdIds(acct, token, ttl, client, pageTokens, pageIds) {
  const pageId = await resolvePageId(client, pageTokens, pageIds);
  if (!pageId) return null;
  const meta = await adIdsAllStatuses(acct, token, ttl); // รวมแอดที่ถูกลบแล้ว ให้ยอดครบเท่า Ads Manager
  const ids = [];
  (meta.data || []).forEach((a) => {
    const c = a.creative;
    if (!c) return; // ไม่มีครีเอทีฟเหลือเลย ระบุเพจไม่ได้ — ตัดออก
    const postId = c.effective_object_story_id || c.object_story_id || null;
    if (!postId || postId.split("_")[0] === pageId) ids.push(a.id);
  });
  return ids;
}

/** หา Page ID จาก Page Access Token ของ client นั้นๆ (PAGE_TOKENS[client])
 *  ใช้กรองแอดที่โพสต์มาจากเพจอื่นออก เวลา ad account เดียวรันแคมเปญให้หลายเพจปนกัน */
async function pageIdOf(pageToken) {
  if (!pageToken) return null;
  try {
    const qs = new URLSearchParams({ fields: "id", access_token: pageToken });
    const r = await fetch(`https://graph.facebook.com/${V}/me?${qs}`, {
      cf: { cacheTtl: 3600, cacheEverything: true },
    });
    const j = await r.json();
    return j && j.id ? j.id : null;
  } catch {
    return null;
  }
}

/** ครีเอทีฟของทุกแอด — ขอทุกฟิลด์รูปที่เป็นไปได้ เพราะแต่ละชนิดแอดเก็บคนละที่ */
async function adCreatives(acct, token, ttl = 86400) {
  const fields =
    "id,name,effective_status,creative{" +
    "id,object_type,effective_object_story_id,object_story_id," +
    "thumbnail_url,image_url,image_hash,body,title," +
    "asset_feed_spec{images{hash,url},videos{thumbnail_url,thumbnail_hash}}," +
    "object_story_spec{" +
    "link_data{message,picture,image_hash,child_attachments{picture,image_hash}}," +
    "video_data{message,image_url,image_hash}," +
    "photo_data{image_hash,url}" +
    "}}";
  const qs = new URLSearchParams({
    fields,
    thumbnail_width: "600",
    thumbnail_height: "600",
    limit: "200",
    access_token: token,
  });
  return fetchPaged(`https://graph.facebook.com/${V}/act_${acct}/ads?${qs}`, ttl); // ค่าเริ่มต้น cache รายวัน — แอดใหม่โผล่วันถัดไป หรือกดรีเฟรช (fresh=1) เพื่อเห็นทันที
}

/** ลิงก์ถาวรของรูปในไลบรารี — join ด้วย image_hash (thumbnail_url ไม่มีตัวถาวร) */
async function adImages(acct, token) {
  const qs = new URLSearchParams({
    fields: "hash,permanent_url,url",
    limit: "500",
    access_token: token,
  });
  return fetchPaged(`https://graph.facebook.com/${V}/act_${acct}/adimages?${qs}`, 86400);
}

/** หา URL รูปของแอด — pageToken จำเป็นสำหรับ Promoted post
 *  expectedAcct: account_id (ไม่มี "act_") ของ client ที่ขอมา — กันคนเดา/วน adId ของ client อื่น
 *  (หรือ ad account อื่นในสิทธิ์ META_TOKEN เดียวกัน) แล้วดึงรูปออกไปได้
 *  expectedPageId: Page ID ของ client นี้ — กัน ad ที่อยู่บัญชีเดียวกันแต่โพสต์มาจากเพจอื่น (ยืนยันแล้วว่ามีจริง
 *  เช่น ad account เดียวรันทั้งเพจ ORX และเพจสมุนไพรอื่นปนกัน) ถ้าโพสต์เป็นของเพจอื่น จะไม่คืนรูปเลย (ไม่ fallback ไปฟิลด์ตรงๆ ของครีเอทีฟ) */
async function resolveAdImage(adId, token, pageToken, expectedAcct, expectedPageId) {
  const fields =
    "account_id,creative{id,object_type,effective_object_story_id,object_story_id,thumbnail_url,image_url,image_hash," +
    "asset_feed_spec{images{hash,url},videos{thumbnail_url}}," +
    "object_story_spec{link_data{picture,image_hash,child_attachments{picture,image_hash}}," +
    "video_data{image_url,image_hash},photo_data{url,image_hash}}}";
  const qs = new URLSearchParams({
    fields,
    thumbnail_width: "800",
    thumbnail_height: "800",
    access_token: token,
  });
  const r = await fetch(`https://graph.facebook.com/${V}/${adId}?${qs}`, {
    cf: { cacheTtl: 86400, cacheEverything: true },
  });
  const j = await r.json();
  if (!j || j.error || !j.creative) return null;
  if (expectedAcct && String(j.account_id || "") !== String(expectedAcct)) return null; // adId เป็นของบัญชีอื่น ไม่ใช่ของ client นี้
  const c = j.creative;
  const postId0 = c.effective_object_story_id || c.object_story_id;
  if (expectedPageId && postId0 && postId0.split("_")[0] !== expectedPageId) return null; // ad นี้เป็นของเพจอื่น ในบัญชีเดียวกัน

  /* 1) Promoted post → รูปจริงอยู่ที่ตัวโพสต์ ต้องใช้ Page Token
        (User Token จะโดน error #10 แม้จะมีสิทธิ์ pages_read_engagement แล้วก็ตาม) */
  const postId = c.effective_object_story_id || c.object_story_id;
  if (postId) {
    const pi = await postImage(postId, pageToken || token);
    if (pi) return pi;
  }

  /* 2) ฟิลด์ในครีเอทีฟตามชนิดแอด */
  const direct = pickImage(c, {});
  if (direct) return direct;

  /* 3) แปลง image_hash → ลิงก์ถาวร */
  const hash = firstHash(c);
  if (!hash) return null;
  const acct = (c.id || "").split(":")[0];
  if (!acct) return null;
  const qs2 = new URLSearchParams({ fields: "permanent_url,url", hashes: `["${hash}"]`, access_token: token });
  const r2 = await fetch(`https://graph.facebook.com/${V}/act_${acct}/adimages?${qs2}`);
  const j2 = await r2.json();
  const im = (j2.data || [])[0];
  return im ? im.permanent_url || im.url || null : null;
}

/**
 * รูปจากโพสต์ต้นทางของ Promoted post
 * ต้องมีสิทธิ์ pages_read_engagement ไม่งั้น Meta จะตอบ error code 10
 * ไล่หาความละเอียดสูงสุด:
 *   1) attachments.target.id → photo → images[] เลือกกว้างสุด (ต้นฉบับ)
 *   2) attachments.target.id → video → thumbnails[] / format[] เลือกกว้างสุด
 *   3) attachments.media.image.src (ย่อแล้ว แต่ใหญ่กว่า 64px มาก)
 *   4) full_picture
 */
async function postImage(postId, token) {
  try {
    const qs = new URLSearchParams({
      fields: "full_picture,attachments{type,media,target,subattachments{media,target}}",
      access_token: token,
    });
    const r = await fetch(`https://graph.facebook.com/${V}/${postId}?${qs}`, {
      cf: { cacheTtl: 86400, cacheEverything: true },
    });
    const j = await r.json();
    if (!j || j.error) return null;

    const att = j.attachments && j.attachments.data && j.attachments.data[0];
    const sub = att && att.subattachments && att.subattachments.data && att.subattachments.data[0];
    const targetId =
      (att && att.target && att.target.id) || (sub && sub.target && sub.target.id) || null;

    if (targetId) {
      const hi = (await photoBest(targetId, token)) || (await videoBest(targetId, token));
      if (hi) return hi;
    }
    const attSrc =
      (att && att.media && att.media.image && att.media.image.src) ||
      (sub && sub.media && sub.media.image && sub.media.image.src);
    if (attSrc) return attSrc;
    return j.full_picture || null;
  } catch {
    return null;
  }
}

/** photo → images[] เลือกกว้างสุด */
async function photoBest(id, token) {
  try {
    const qs = new URLSearchParams({ fields: "images,source", access_token: token });
    const r = await fetch(`https://graph.facebook.com/${V}/${id}?${qs}`, {
      cf: { cacheTtl: 86400, cacheEverything: true },
    });
    const j = await r.json();
    if (!j || j.error) return null;
    if (Array.isArray(j.images) && j.images.length) {
      const best = j.images.reduce((a, b) => ((b.width || 0) > (a.width || 0) ? b : a));
      if (best && best.source) return best.source;
    }
    return j.source || null;
  } catch {
    return null;
  }
}

/** video → thumbnails[] หรือ format[] เลือกกว้างสุด (โฆษณาวิดีโอ) */
async function videoBest(id, token) {
  try {
    const qs = new URLSearchParams({
      fields: "thumbnails{uri,width,height,is_preferred},format{picture,width,height},picture",
      access_token: token,
    });
    const r = await fetch(`https://graph.facebook.com/${V}/${id}?${qs}`, {
      cf: { cacheTtl: 86400, cacheEverything: true },
    });
    const j = await r.json();
    if (!j || j.error) return null;

    const th = j.thumbnails && j.thumbnails.data;
    if (Array.isArray(th) && th.length) {
      // เอาตัวที่ Meta ทำเครื่องหมาย preferred ก่อน ถ้าไม่มีเอาตัวกว้างสุด
      const pref = th.find((t) => t.is_preferred && t.uri);
      const wide = th.reduce((a, b) => ((b.width || 0) > (a.width || 0) ? b : a));
      if (wide && (wide.width || 0) >= 640) return wide.uri;
      if (pref) return pref.uri;
      if (wide && wide.uri) return wide.uri;
    }
    const fm = j.format;
    if (Array.isArray(fm) && fm.length) {
      const best = fm.reduce((a, b) => ((b.width || 0) > (a.width || 0) ? b : a));
      if (best && best.picture) return best.picture;
    }
    return j.picture || null;
  } catch {
    return null;
  }
}

/**
 * ทางสำรองสุดท้าย: ลองขยาย thumbnail_url ที่ Meta ย่อไว้ 64x64
 * บาง URL ยอมให้เปลี่ยนขนาดใน stp ได้ บาง URL ลายเซ็นไม่ตรงแล้วโดนปฏิเสธ
 * → /img จะลองตัวขยายก่อน ถ้าไม่ผ่านค่อยถอยกลับด้วย restoreThumb()
 * เก็บขนาดเดิมไว้ท้าย URL (#o=) เพื่อให้ถอยกลับได้ถูกต้อง
 */
function upgradeThumb(u) {
  if (!u || typeof u !== "string") return u;
  const m = u.match(/([_.])p(\d+)x(\d+)/);
  if (!m) return u;
  const up = u.replace(/([_.])p\d+x\d+/, "$1p1080x1080");
  return up + "#o=" + m[2] + "x" + m[3];
}

/** ถอยกลับไปใช้ขนาดเดิมที่ Meta ให้มา (ตัวที่ลายเซ็นถูกต้องแน่นอน) */
function restoreThumb(u) {
  if (!u || typeof u !== "string") return u;
  const i = u.indexOf("#o=");
  if (i === -1) return u;
  const orig = u.slice(i + 3);
  return u.slice(0, i).replace(/([_.])p\d+x\d+/, "$1p" + orig);
}

function placeholder(cors) {
  // SVG เทาๆ กันการ์ดพัง เวลาหารูปไม่เจอจริงๆ
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400">` +
    `<rect width="600" height="400" fill="#0B241A"/>` +
    `<text x="300" y="205" fill="#5E7A6C" font-family="sans-serif" font-size="18" text-anchor="middle">ไม่พบรูปพรีวิว</text></svg>`;
  return new Response(svg, {
    headers: { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=3600", ...cors },
  });
}

/* ================= helpers ================= */

function safeParse(s) {
  try { return JSON.parse(s); } catch { return null; }
}

function av(actions, needle) {
  if (!Array.isArray(actions)) return 0;
  const hit = actions.find((a) => a.action_type && a.action_type.includes(needle));
  return hit ? parseFloat(hit.value) || 0 : 0;
}

const num = (v) => parseFloat(v) || 0;

/** ข้อความโฆษณา — อยู่คนละที่ตามชนิดแอดเช่นกัน */
function pickBody(c) {
  const oss = c.object_story_spec || {};
  return (
    c.body ||
    (oss.link_data && oss.link_data.message) ||
    (oss.video_data && oss.video_data.message) ||
    c.title ||
    null
  );
}

/**
 * ไล่หารูปตามลำดับ — ตัวแรกที่เจอชนะ
 * เรียงจาก "รูปเต็มคุณภาพดี" ไป "รูปย่อ" ท้ายสุด
 */
function pickImage(c, hashToUrl) {
  const oss = c.object_story_spec || {};
  const afs = c.asset_feed_spec || {};
  const cands = [
    c.image_url,                                                   // standard image ads
    oss.link_data && oss.link_data.picture,                        // promoted post / link ads
    oss.photo_data && oss.photo_data.url,                          // photo ads
    oss.video_data && oss.video_data.image_url,                    // video ads (thumbnail)
    afs.images && afs.images[0] && afs.images[0].url,              // dynamic creative
    afs.videos && afs.videos[0] && afs.videos[0].thumbnail_url,    // dynamic video
    oss.link_data && oss.link_data.child_attachments &&
      oss.link_data.child_attachments[0] && oss.link_data.child_attachments[0].picture, // carousel
    hashToUrl[c.image_hash],                                       // ลิงก์ถาวรจาก adimages
    hashToUrl[oss.link_data && oss.link_data.image_hash],
    upgradeThumb(c.thumbnail_url),                                 // ท้ายสุด: รูปย่อ 64px ที่พยายามขยายแล้ว
  ];
  return cands.find((u) => typeof u === "string" && u.length > 0) || null;
}

function firstHash(c) {
  const oss = c.object_story_spec || {};
  const afs = c.asset_feed_spec || {};
  return (
    c.image_hash ||
    (oss.link_data && oss.link_data.image_hash) ||
    (oss.photo_data && oss.photo_data.image_hash) ||
    (oss.video_data && oss.video_data.image_hash) ||
    (afs.images && afs.images[0] && afs.images[0].hash) ||
    null
  );
}

/** รายวัน — สำหรับกราฟ */
/** ยอดรวมทั้งช่วง (ไม่แบ่งวัน) — reach/frequency ในนี้คือค่า dedup จริงจาก Meta ตรงกับ Ads Manager */
function mapTotal(d) {
  return {
    spend: Math.round(num(d.spend)),
    reach: num(d.reach),
    impressions: num(d.impressions),
    clicks: num(d.clicks),
    linkClicks: av(d.actions, "link_click"),
    ctr: num(d.ctr),
    cpc: num(d.cpc),
    frequency: num(d.frequency),
    reactions: av(d.actions, "post_reaction"),
    comments: av(d.actions, "comment"),
    messages: av(d.actions, "messaging_conversation_started"),
    closed: av(d.actions, "purchase"),
  };
}

function mapDay(d) {
  return {
    date: d.date_start,
    spend: Math.round(num(d.spend)),
    reach: num(d.reach),
    impressions: num(d.impressions),
    clicks: num(d.clicks),
    linkClicks: av(d.actions, "link_click"),
    ctr: num(d.ctr),
    cpc: num(d.cpc),
    frequency: num(d.frequency),
    reactions: av(d.actions, "post_reaction"),
    comments: av(d.actions, "comment"),
    messages: av(d.actions, "messaging_conversation_started"),
    closed: av(d.actions, "purchase"),
  };
}

/** ระดับ ad */
function mapAd(d, cr, imgBase) {
  const spend = Math.round(num(d.spend));
  const messages = av(d.actions, "messaging_conversation_started");
  return {
    id: d.ad_id,
    name: d.ad_name,
    adsetId: d.adset_id,
    adsetName: d.adset_name,
    campaignId: d.campaign_id,
    campaignName: d.campaign_name,
    objective: d.objective || "",
    spend,
    reach: num(d.reach),
    impressions: num(d.impressions),
    clicks: num(d.clicks),
    linkClicks: av(d.actions, "link_click"),
    ctr: num(d.ctr),
    cpc: num(d.cpc),
    reactions: av(d.actions, "post_reaction"),
    comments: av(d.actions, "comment"),
    shares: av(d.actions, "share"),
    saves: av(d.actions, "post_save"),
    profileVisits: av(d.actions, "profile_visit"),
    pageLikes: av(d.actions, "like"),
    igFollows: av(d.actions, "follow"),
    videoViews: av(d.actions, "video_view"),
    messages,
    purchases: av(d.actions, "purchase"),
    costPerMessage: messages ? spend / messages : 0,
    postId: cr ? cr.postId : null,
    body: cr ? cr.body : null,
    status: cr ? cr.status : null,
    creativeType: cr ? cr.type : null,
    hasImage: !!(cr && cr.image),
    img: imgBase + d.ad_id,   // ให้หน้าเว็บใช้ตัวนี้เป็น src ของ <img>
  };
}

/** รวมรายแอด → adset / campaign */
function rollup(ads, idKey, nameKey, extra) {
  const map = {};
  ads.forEach((a) => {
    const id = a[idKey];
    if (!map[id]) {
      map[id] = {
        id, name: a[nameKey], ...(extra ? extra(a) : {}),
        spend: 0, reach: 0, impressions: 0, clicks: 0, linkClicks: 0,
        reactions: 0, comments: 0, messages: 0, purchases: 0, adCount: 0,
      };
    }
    const m = map[id];
    m.spend += a.spend;
    m.reach += a.reach;          // นับซ้ำได้ — อย่าใช้เป็น reach จริงระดับแคมเปญ
    m.impressions += a.impressions;
    m.clicks += a.clicks;
    m.linkClicks += a.linkClicks;
    m.reactions += a.reactions;
    m.comments += a.comments;
    m.messages += a.messages;
    m.purchases += a.purchases;
    m.adCount += 1;
  });
  return Object.values(map)
    .map((m) => ({
      ...m,
      ctr: m.impressions ? (m.clicks / m.impressions) * 100 : 0,
      cpc: m.clicks ? m.spend / m.clicks : 0,
      costPerMessage: m.messages ? m.spend / m.messages : 0,
    }))
    .sort((a, b) => b.spend - a.spend);
}
