// The labels of things and boxes (plan/design-home-auto.md §6.3, §6.5 BelongingLabels; service/ironstone/home/BelongingLabels.js, screen/HomeAndAuto/Label.xml and Belongings/Labels.xml): what is on one, where
// its code leads and for whom, a label that is printed for a box to come, and a move by a scanned label. Bob organizes the Jones household, Carol is a member of it and organizes the Smiths', Sam is a child
// with the app, Leo one without it, Pat works for Bob Jones Consulting and is of no household, and Ada runs the server and has no organization.
// Run: ./moq test mr-home --spec HomeLabels
const kit = ec.resource.script("component://mr-home/test/HomeSpecLib.js").lib({prefix: "HQY", call, login, signedInAgo})
const {id, rows, system} = kit
const {walk, has} = ec.resource.script("component://mr-home/test/HomeWalkLib.js")
const {visit} = walk({...kit, login, logout, call, home: id("JONES")})
const {people, inAuto, store} = ec.resource
    .script("component://mr-home/test/HomeBelongingFixture.js")
    .belongings({...kit, make: kit.make})
const pages = ec.resource.script("component://mr-home/service/ironstone/home/BelongingPages.js")
const labels = ec.resource.script("component://mr-home/service/ironstone/home/BelongingLabels.js")
const [LABEL, LABELS, BOXFORM, THING] = ["Label", "Belongings/Labels", "Belongings/BoxForm", "Belongings/BelongingDetail"].map(
    path => "HomeAndAuto/" + path
)
const NOTHING = "This label leads to nothing here"
const at = {}
// The labels as Labels.xml shows them to somebody: {text: link}, and the page
const shown = (name, asked, home) => inAuto(name, () => labels.page(asked), home)
const linkOf = (asked, home) => shown(home === "SMITH" ? "CAROL" : "BOB", asked, home).shownList[0].link
const valuesOf = link =>
    Object.fromEntries(
        link
            .split("?")[1]
            .split("&")
            .map(each => each.split("=").map(decodeURIComponent))
    )
// where somebody comes to by a link: the page, or what is said there
function comesTo(name, link, home = id("JONES")) {
    const {householdPartyId, ...values} = valuesOf(link)
    return visit(
        name,
        go => {
            const asked = {...values, householdPartyId}
            const address = go.headers(LABEL, asked, "Location", "X-Redirect-To").find(Boolean)
            if (address) return address.replace(/^.*\/HomeAndAuto\//, "")
            const page = go.page(LABEL, asked)
            return [NOTHING, "No box has this number yet", "Add this box"].filter(words => page.includes(words)).join() || page
        },
        home
    )
}
const scans = (name, scanned, kind, home) => inAuto(name, () => ({found: pages.scanned(scanned, kind)}), home).found
const names = found => Array.from(found || [], row => row.id).join()

spec({
    stepwise: true,
    setupSpec() {
        Object.assign(at, people())
        at.winter = store("BOB", "store#Box", {boxName: "Winter <b>clothes</b>", facilityId: at.garage}).containerId
        at.mower = store("BOB", "store#Belonging", {
            ...{assetName: 'Lawn <b>mower</b> 24"', facilityId: at.garage, classEnumId: "AsClsTool", serialNumber: "GF-77123"},
            ...{acquireCost: "349.50", acquireCostUomId: "USD", comments: "Hidden key inside"}
        }).assetId
        at.hats = store("BOB", "store#Belonging", {assetName: "Hats", containerId: at.winter}).assetId
        at.lamp = store("BOB", "store#Belonging", {assetName: "Lamp"}).assetId
        at.theirs = store("CAROL", "store#Belonging", {assetName: "Their saw"}, "SMITH").assetId
    },
    cleanup() {
        ec.message.clearErrors()
    }
})

feature("a label has a name, a number and a code, and nothing private; another household's things get none", {
    when() {
        at.boxNumber = inAuto("BOB", () => pages.boxOf(at.winter)).box.boxNumber
        at.page = shown("SAM", {assetIds: [at.mower, at.theirs].join(), boxIds: at.winter, sheet: "a4x21", startAt: "3"})
        at.print = inAuto("SAM", () => ({
            html: labels.printed({assetIds: at.mower, boxIds: at.winter, sheet: "a4x21", startAt: "3"})
        })).html
        at.oneEach = inAuto("SAM", () => ({html: labels.printed({assetIds: at.mower, boxIds: at.winter, sheet: "one62"})})).html
        at.screen = visit("SAM", go => go.page(LABELS, {assetIds: at.mower, boxIds: at.winter}))
        at.refused = {
            gus: visit("GUS", go => go.page(LABELS, {assetIds: at.mower})),
            pat: visit("PAT", go => go.page(LABELS, {assetIds: at.mower})),
            ada: visit("ADA", go => go.page(LABELS, {assetIds: at.mower}))
        }
    },
    then() {
        at.page.shownList.map(row => row.kind + ":" + row.id).join() == `box:${at.winter},thing:${at.mower}`
        at.page.missed == 1
        !!at.page.missedText
        // the text of the names, never their markup
        at.print.includes("Winter &lt;b&gt;clothes&lt;/b&gt;")
        at.print.includes("Lawn &lt;b&gt;mower&lt;/b&gt;")
        at.print.includes("Box " + at.boxNumber)
        at.print.includes("No. " + at.mower)
        has(at.print, "GF-77123", "349", "Hidden key", "Garage") == ""
        // the third place of the first row: 7.2 + 2 × 66
        at.print.includes("left:139.20mm;top:15.10mm")
        at.print.split('class="sheet"').length == 2
        at.oneEach.split('class="sheet"').length == 3
        at.oneEach.includes("size:62mm 29mm")
        at.screen.includes("Lawn")
        has(at.refused.gus, "Lawn") == ""
        has(at.refused.pat, "Lawn") == ""
        has(at.refused.ada, "Lawn") == ""
    }
})

feature("a code leads who is of the household to the page, and tells anybody else one and the same", {
    when() {
        at.thingLink = linkOf({assetIds: at.mower})
        at.boxLink = linkOf({boxIds: at.winter})
        at.theirLink = linkOf({assetIds: at.theirs}, "SMITH")
        const gone = at.thingLink.replace("assetId=" + at.mower, "assetId=NOSUCH")
        const otherServer = at.thingLink.replace(/mark=\w+/, "mark=00000000")
        const mixed = at.thingLink.replace("assetId=" + at.mower, "assetId=" + at.theirs)
        at.led = {
            bob: comesTo("BOB", at.thingLink),
            sam: comesTo("SAM", at.boxLink),
            carol: comesTo("CAROL", at.theirLink, id("SMITH")),
            // of a household that is not theirs, whatever it is of
            bobTheirs: comesTo("BOB", at.theirLink),
            gone: comesTo("BOB", gone),
            otherServer: comesTo("BOB", otherServer),
            mixed: comesTo("BOB", mixed),
            pat: comesTo("PAT", at.thingLink, null),
            leo: comesTo("LEO", at.thingLink)
        }
        // what was given away keeps its page, for who may see it
        const chair = store("BOB", "store#Belonging", {assetName: "Old chair"}).assetId
        const chairLink = linkOf({assetIds: chair})
        store("BOB", "retire#Belonging", {assetId: chair, endReasonEnumId: "AerGivenAway"})
        at.given = {chair, sam: comesTo("SAM", chairLink), leo: comesTo("LEO", chairLink)}
    },
    then() {
        at.thingLink.includes("/qapps/HomeAndAuto/Label?householdPartyId=")
        at.led.bob.startsWith("Belongings/BelongingDetail/About?")
        at.led.bob.includes("assetId=" + at.mower)
        at.led.sam.startsWith("Belongings/BoxDetail?")
        at.led.sam.includes("containerId=" + at.winter)
        at.led.carol.includes("assetId=" + at.theirs)
        at.led.bobTheirs == NOTHING
        at.led.gone == NOTHING
        at.led.otherServer == NOTHING
        at.led.mixed == NOTHING
        has(at.led.pat, "Lawn", "mower") == ""
        has(at.led.leo, "Lawn", "mower") == ""
        at.given.sam.includes("assetId=" + at.given.chair)
        has(at.given.leo, "chair", at.given.chair) == ""
    }
})

feature("the scan field takes a label, a number and a barcode, and a label of elsewhere names nothing", {
    when() {
        at.scans = {
            thing: names(scans("SAM", at.thingLink)),
            box: names(scans("SAM", at.boxLink)),
            typed: names(scans("SAM", at.boxNumber, "box")),
            wrongKind: names(scans("SAM", at.thingLink, "box")),
            theirs: names(scans("BOB", at.theirLink)),
            smith: names(scans("CAROL", at.thingLink, null, "SMITH")),
            other: names(scans("BOB", "https://example.com/HomeAndAuto/Label"))
        }
    },
    then() {
        at.scans.thing == "thing:" + at.mower
        at.scans.box == "box:" + at.winter
        at.scans.typed == "box:" + at.winter
        at.scans.wrongKind == ""
        at.scans.theirs == ""
        at.scans.smith == ""
        at.scans.other == ""
    }
})

feature("a thing is moved into the box whose label is scanned or whose number is typed, before the box that is chosen", {
    when() {
        at.other = store("BOB", "store#Box", {boxName: "Lights", facilityId: at.attic}).containerId
        const boxOf = assetId => rows("mantle.product.asset.Asset", {assetId})[0].containerId
        const move = (assetId, values) =>
            visit("BOB", go => go.post(THING + "/move", {assetId, toContainerId: at.other, ...values})).error || ""
        at.moves = [
            [move(at.lamp, {toScanned: "box:" + at.winter}), boxOf(at.lamp)],
            [move(at.lamp, {}), boxOf(at.lamp)],
            [move(at.lamp, {toScanned_scanText: at.boxNumber}), boxOf(at.lamp)],
            [move(at.lamp, {toScanned_scanText: "no such box"}), boxOf(at.lamp)],
            [move(at.lamp, {toScanned_scanText: at.theirLink}), boxOf(at.lamp)]
        ]
    },
    then() {
        at.moves[0].join() == "," + at.winter
        at.moves[1].join() == "," + at.other
        at.moves[2].join() == "," + at.winter
        at.moves[3][0].includes("No box of the household has that label or number")
        at.moves[3][1] == at.winter
        at.moves[4][0].includes("No box of the household has that label or number")
        at.moves[4][1] == at.winter
    }
})

feature(
    "a label for a box to come leads to adding the box, and to the box once it is there; who may only look is told that there is none",
    {
        when() {
            const make = (name, values, home) => visit(name, go => go.post(LABELS + "/blank", values), home).error || ""
            at.made = [
                make("BOB", {firstNumber: "40", labelCount: "3"}),
                make("BOB", {firstNumber: "x", labelCount: "3"}),
                make("BOB", {firstNumber: "40", labelCount: "301"})
            ]
            at.samMade = make("SAM", {firstNumber: "90", labelCount: "3"})
            at.next = {
                bob: shown("BOB", {}).nextNumber,
                sam: shown("SAM", {}).nextNumber,
                smith: shown("CAROL", {}, "SMITH").nextNumber
            }
            at.blank = shown("BOB", {firstNumber: "40", labelCount: "3"})
            at.samBlank = shown("SAM", {firstNumber: "40", labelCount: "3"})
            const link = at.blank.shownList[1].link
            at.before = {
                bob: comesTo("BOB", link),
                sam: comesTo("SAM", link),
                scan: names(scans("BOB", link)),
                samScan: names(scans("SAM", link))
            }
            at.form = visit("BOB", go => go.page(BOXFORM, {wanted: "41"}))
            at.plainForm = inAuto("BOB", () => pages.boxForm({})).values.boxNumber
            at.added = store("BOB", "store#Box", {boxNumber: "41", boxName: "Ropes", facilityId: at.garage}).containerId
            at.after = {sam: comesTo("SAM", link), scan: names(scans("SAM", link))}
            // another household's label of the same number is none of theirs, where a number alone would name their own next box
            at.smithScan = names(scans("CAROL", link, null, "SMITH"))
        },
        then() {
            at.made[0] == ""
            at.made[1].includes("whole number")
            at.made[2].includes("from 1 to 300")
            at.samMade != ""
            at.next.bob == "43"
            at.next.sam == null
            at.next.smith == "1"
            at.blank.shownList.map(row => row.numberText).join() == "Box 40,Box 41,Box 42"
            at.samBlank.shownList.length == 0
            at.before.bob.includes("Add this box")
            at.before.sam == "No box has this number yet"
            at.before.scan == "number:41"
            at.before.samScan == ""
            at.form.includes('"41"')
            at.plainForm == "43"
            at.after.sam.includes("containerId=" + at.added)
            at.after.scan == "box:" + at.added
            at.smithScan == ""
        }
    }
)

feature(
    "who asks for labels of boxes to come gets the next numbers that are free, whatever somebody else got since the page was opened, and a number that is too high is refused",
    {
        when() {
            const make = (name, values) =>
                visit(name, go => {
                    const {error} = go.post(LABELS + "/blank", values)
                    const address = error ? "" : go.headers(LABELS + "/blank", {}, "Location").join()
                    return error || address
                })
            const reserve = (name, firstNumber, labelCount = 10) =>
                inAuto(name, () => labels.makeBlank({firstNumber, labelCount})).firstNumber
            at.pages = ["BOB", "CAROL"].map(name => shown(name, {}).blankValues.firstNumber)
            at.got = [reserve("BOB", ""), reserve("CAROL", null), reserve("BOB", "")]
            at.tooHigh = make("BOB", {firstNumber: "999999999", labelCount: "1"})
            at.afterHigh = shown("BOB", {}).nextNumber
            reserve("BOB", "99990", 5)
            at.high = shown("BOB", {})
            reserve("BOB", "", 5)
            at.used = ["100000", ""].map(firstNumber => make("BOB", {firstNumber, labelCount: "1"}))
            at.samReset = visit("SAM", go => go.post(LABELS + "/reset")).error || ""
            visit("BOB", go => go.post(LABELS + "/reset"))
            at.reset = shown("BOB", {})
        },
        then() {
            at.pages.every(number => number === null)
            at.got.join() == "43,53,63"
            at.tooHigh.includes("up to 99999")
            at.afterHigh == "73"
            at.high.nextNumber == "99995"
            at.used[0].includes("up to 99999")
            at.used[1].includes("count on from the boxes")
            at.high.isAhead
            at.samReset != ""
            at.reset.nextNumber == "42"
            !at.reset.isAhead
        }
    }
)

feature("of more than are printed at once the first are, and the page says how many were chosen", {
    when() {
        const ids = [at.mower, at.hats, ...Array.from({length: 1998}, (_, n) => "HQY_NONE_" + n)]
        at.cut = labels.firstOf({assetIds: ids, boxIds: [at.winter]})
        at.many = shown("BOB", at.cut)
        at.few = shown("BOB", {assetIds: [at.mower, "HQY_NONE"].join()})
        at.address = visit("BOB", go =>
            go.headers(LABELS + "/show", {assetIds: ids.join()}, "Location", "X-Redirect-To")
        ).join().length
    },
    then() {
        at.cut.assetIds.split(",").length == 299
        at.many.cutText.includes("first 300 of 2001")
        at.many.values.assetIds.split(",").length == 299
        at.few.cutText == null
        at.few.missedText.includes("not listed any more")
        at.address < 8000
    }
})
