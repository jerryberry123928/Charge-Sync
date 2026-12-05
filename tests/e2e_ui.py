# End-to-end UI test (Playwright). Requires backend on :8000 (freshly seeded + restarted) and frontend on :5173.
# Run: pip install playwright && python -m playwright install chromium && python tests/e2e_ui.py
# Set CHROME_PATH to use an existing Chrome/Chromium instead of the Playwright download.
import asyncio, os, time, re
from playwright.async_api import async_playwright, expect

BASE = "http://127.0.0.1:5173"
OUT = os.environ.get("E2E_SHOTS_DIR", "/tmp")
results = []

def ok(name): results.append(("PASS", name)); print("PASS", name)

async def toast(pg, pattern, timeout=8000):
    loc = pg.locator(".toast").filter(has_text=re.compile(pattern, re.I)).last
    await expect(loc).to_be_visible(timeout=timeout)
    return await loc.inner_text()

async def login(pg, email, pw):
    await pg.goto(BASE + "/login")
    await pg.fill("input[type=email]", email); await pg.fill("input[type=password]", pw)
    await pg.click("form button[type=submit]")
    await pg.wait_for_url("**/app")

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get("CHROME_PATH") or None, args=["--no-sandbox"])
        errs = []
        def new_page(ctx):
            async def mk():
                pg = await ctx.new_page()
                pg.on("pageerror", lambda e: errs.append(str(e)))
                pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "Failed to load resource" not in m.text else None)
                return pg
            return mk()

        # ---------------- Public + auth ----------------
        ctx = await b.new_context(viewport={"width": 1440, "height": 900})
        pg = await new_page(ctx)
        await pg.goto(BASE + "/")
        await expect(pg.locator(".hero-art__display")).not_to_have_text("—", timeout=5000)
        await expect(pg.locator(".station-card")).to_have_count(4)
        ok("landing loads live public overview (kiosk % + 4 stations)")
        await pg.goto(BASE + "/app/stations")
        await pg.wait_for_url(re.compile(r"/login\?next="))
        ok("protected route redirects to login with next=")
        await pg.fill("input[type=email]", "ananya.rao@evdriver.in"); await pg.fill("input[type=password]", "wrong-pass")
        await pg.click("form button[type=submit]")
        await expect(pg.locator(".form-error")).to_contain_text("Invalid email or password")
        ok("bad password shows backend error")
        # register
        email = f"qa.driver.{int(time.time())}@example.com"
        await pg.goto(BASE + "/register")
        await pg.get_by_label("First name").fill("Qa"); await pg.get_by_label("Last name").fill("Driver")
        await pg.get_by_label("Email").fill(email); await pg.get_by_label("Phone").fill("+91-9000011111")
        await pg.get_by_label("Password").fill("Secret@123")
        await pg.click("form button[type=submit]")
        await pg.wait_for_url("**/app")
        await toast(pg, "Account created")
        ok("register creates account and signs in")
        # add vehicle as new driver
        await pg.get_by_role("button", name="Add vehicle").first.click()
        plate = f"KA-99-QA-{int(time.time())%10000}"
        await pg.get_by_label("Number plate").fill(plate); await pg.get_by_label("Make and model").fill("Tata Punch EV")
        await pg.get_by_label("Battery capacity (kWh)").fill("35")
        await pg.locator(".modal__foot button[type=submit]").click()
        await toast(pg, "added")
        await expect(pg.locator(".list").get_by_text(plate)).to_be_visible()
        ok("driver adds own vehicle")
        await ctx.close()

        # ---------------- Driver flows ----------------
        ctx = await b.new_context(viewport={"width": 1440, "height": 900})
        pg = await new_page(ctx)
        await login(pg, "ananya.rao@evdriver.in", "User@123")
        # telemetry is operator-only
        await pg.goto(BASE + "/app/telemetry"); await pg.wait_for_url(re.compile(r"/app$"))
        ok("driver blocked from operator-only telemetry route")
        # book charger 3 far in future
        await pg.goto(BASE + "/app/stations")
        row = pg.locator(".charger-row").filter(has_text="#3 Exicom")
        await row.get_by_role("button", name="Book").click()
        start = pg.get_by_label("Start"); end = pg.get_by_label("End")
        await start.fill("2027-03-10T10:00"); await end.fill("2027-03-10T11:00")
        await pg.get_by_role("button", name="Check availability").click()
        await expect(pg.locator(".availability--ok")).to_be_visible()
        ok("availability check says slot is free")
        await pg.get_by_role("button", name="Book slot").click()
        await toast(pg, "Booked charger #3")
        ok("booking created")
        # double booking same slot -> conflict
        await row.get_by_role("button", name="Book").click()
        await pg.get_by_label("Start").fill("2027-03-10T10:30"); await pg.get_by_label("End").fill("2027-03-10T11:30")
        await pg.get_by_role("button", name="Check availability").click()
        await expect(pg.locator(".availability--no")).to_contain_text("overlaps")
        await pg.get_by_role("button", name="Book slot").click()
        await expect(pg.locator(".modal .form-error")).to_contain_text("Double-booking conflict")
        ok("double booking blocked by DB trigger, error shown")
        # client validation end<start
        await pg.get_by_label("End").fill("2027-03-10T09:00")
        await expect(pg.locator(".modal .field__error")).to_contain_text("End time must be later")
        await expect(pg.get_by_role("button", name="Book slot")).to_be_disabled()
        ok("end-before-start validation disables booking")
        await pg.keyboard.press("Escape")
        # cancel it from bookings
        await pg.goto(BASE + "/app/bookings")
        r = pg.locator("tr").filter(has_text="10 Mar")
        await r.get_by_role("button", name="Cancel").click()
        await pg.get_by_role("button", name="Cancel booking").click()
        await toast(pg, "cancelled")
        ok("booking cancelled")
        # start charging on charger 3, then stop & pay
        await pg.goto(BASE + "/app/charging")
        await pg.get_by_role("button", name="Start charging").first.click()
        await pg.get_by_label("Charger").select_option("3")
        await pg.locator(".modal__foot button[type=submit]").click()
        await toast(pg, "Charging started")
        await expect(pg.locator(".spotlight")).to_be_visible()
        ok("charging session started; live card shown")
        await pg.screenshot(path=f"{OUT}/e2e_active_session.png")
        await pg.get_by_role("button", name="Stop and pay").first.click()
        await pg.get_by_label("Energy delivered (kWh)").fill("12.5")
        await expect(pg.locator(".bill strong")).to_have_text(re.compile(r"225"))
        await pg.screenshot(path=f"{OUT}/e2e_stop_modal.png")
        await pg.locator(".modal__foot button[type=submit]").click()
        t = await toast(pg, "Charging stopped")
        assert "225" in t, t
        ok("stop & pay bills 12.5 kWh x 18 = 225 via stored procedure")
        await pg.get_by_role("tab", name=re.compile("Payments")).click()
        await expect(pg.locator("tbody tr").first).to_contain_text("225")
        ok("payment appears in driver payments")
        # phone add/remove
        await pg.goto(BASE + "/app/fleet")
        await pg.get_by_label("Add a phone number").fill("+91-9123456780")
        await pg.get_by_role("button", name="Add", exact=True).click()
        await toast(pg, "Added")
        await pg.get_by_role("button", name="Remove +91-9123456780").click()
        await toast(pg, "Removed")
        ok("driver adds and removes own phone")
        await ctx.close()

        # ---------------- Operator flows ----------------
        ctx = await b.new_context(viewport={"width": 1440, "height": 900})
        pg = await new_page(ctx)
        await login(pg, "jerome.antony@chargesync.in", "Admin@123")
        await expect(pg.locator(".kpis .stat")).to_have_count(4)
        ok("operator overview renders KPIs")
        await pg.goto(BASE + "/app/stations")
        sname = f"QA Koramangala Hub {int(time.time())%10000}"
        await pg.get_by_role("button", name="Add station").click()
        await pg.get_by_label("Station name").fill(sname); await pg.get_by_label("Address").fill("80 Feet Road, Koramangala, Bengaluru")
        await pg.locator(".modal__foot button[type=submit]").click()
        await toast(pg, "added")
        block = pg.locator(".station-block").filter(has_text=sname)
        await expect(block).to_be_visible()
        await block.get_by_role("button", name="Charger").click()
        await pg.get_by_label("Hardware model").fill("QA Delta 60")
        await pg.locator(".modal__foot button[type=submit]").click()
        await toast(pg, "QA Delta 60")
        await expect(block.locator(".charger-row")).to_have_count(1)
        ok("operator adds station and charger")
        sel = block.locator("select")
        await sel.select_option("Maintenance")
        await toast(pg, "maintenance")
        await expect(block.get_by_role("button", name="Book")).to_be_disabled()
        ok("operator sets charger to maintenance; booking disabled")
        # search filter
        await pg.fill("#station-search", "Whitefield")
        await expect(pg.locator(".station-block")).to_have_count(1)
        ok("station search filters")
        # telemetry
        await pg.goto(BASE + "/app/telemetry")
        await pg.get_by_label("Temperature (°C)", exact=True).fill("82")
        await pg.get_by_label("Fault codes", exact=True).fill("ERR_OVERHEAT")
        await pg.get_by_role("button", name="Save reading").click()
        await toast(pg, "flagged as an anomaly")
        await pg.get_by_label("Fault code", exact=True).fill("ERR_OVERHEAT")
        await pg.get_by_role("button", name="Apply filters").click()
        await expect(pg.locator("tbody tr").first).to_contain_text("ERR_OVERHEAT")
        ok("telemetry ingest auto-flagged by trigger; JSONB @> filter works")
        # insights
        await pg.goto(BASE + "/app/insights")
        await pg.get_by_role("button", name="Run forecast").click()
        await toast(pg, "Forecast updated", 20000)
        await expect(pg.locator(".chart__legend li")).to_have_count(4)
        await pg.get_by_role("button", name="Run health check").click()
        await toast(pg, "Health check finished", 20000)
        ok("AI forecast + predictive maintenance run and render")
        await pg.screenshot(path=f"{OUT}/e2e_insights.png", full_page=True)
        # people
        await pg.goto(BASE + "/app/fleet")
        await pg.get_by_role("tab", name=re.compile("People")).click()
        await pg.get_by_role("button", name="Add user").click()
        uemail = f"qa.user.{int(time.time())}@example.com"
        await pg.get_by_label("First name").fill("Temp"); await pg.get_by_label("Last name").fill("Person")
        await pg.get_by_label("Email").fill(uemail)
        await pg.locator(".modal__foot button[type=submit]").click()
        await toast(pg, "Temp Person added")
        await pg.get_by_role("button", name="Edit Temp Person").click()
        await pg.get_by_label("Last name").fill("Persona")
        await pg.locator(".modal__foot button[type=submit]").click()
        await toast(pg, "Saved changes")
        await pg.get_by_role("button", name="Remove Temp Persona").click()
        await pg.locator(".modal__foot").get_by_role("button", name="Remove").click()
        await toast(pg, "removed")
        ok("operator creates, edits and deletes a user")
        # duplicate email error
        await pg.get_by_role("button", name="Add user").click()
        await pg.get_by_label("First name").fill("Dup"); await pg.get_by_label("Last name").fill("User")
        await pg.get_by_label("Email").fill("ananya.rao@evdriver.in")
        await pg.locator(".modal__foot button[type=submit]").click()
        await expect(pg.locator(".modal .form-error")).to_contain_text("Duplicate")
        ok("duplicate email surfaces unique-constraint error")
        await pg.keyboard.press("Escape")
        # logout
        await pg.get_by_role("button", name="Sign out").click()
        await pg.wait_for_url(BASE + "/")
        ok("sign out returns to landing")
        await ctx.close()
        await b.close()
        print("console/page errors:", errs or "none")

asyncio.run(main())
