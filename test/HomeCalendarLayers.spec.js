// The layers that apps compute for a calendar (Mantle's work/CalendarLayers.js, mantle.work.CalendarDavServices define#ProjectionOwner; plan/impl-projects.md
// HK-CALENDAR), with made-up ones: of HOME, of Chores, whose owner is that of an app to come (test/service), and of a business. Bob is in the Jones and the
// Lake household and works in BOSS, Carol has Chores off, Sam is a child, Gus a guest, Ned is in no household and has Chores by hand, and Ola has nothing.
// Run: ./moq test mr-home --spec HomeCalendarLayers
const {id, make, system, organization, person, joins, memberId, change, rows, doing} = ec.resource
    .script("component://mr-home/test/HomeSpecLib.js")
    .lib({prefix: "HYL", call, login, signedInAgo})
const Access = () => ec.resource.script("component://mr-mantle/service/mantle/Access.js")
const [JONES, LAKE] = [id("JONES"), id("LAKE")]
const PROJECTION = "mantle.work.calendar.CalendarProjection"
const CALENDAR = "ironstone.commons.CalendarServices."
const DAV = "mantle.work.CalendarDavServices."
const OWNER = "ironstone.hometest.HomeTestServices."
const LAYERS = {
    HYL_HOME: {appKey: "Chores", ownerServiceName: OWNER + "get#LayerEvents"},
    HYL_WORK: {shownAtFirst: "Y", ownerServiceName: OWNER + "get#ManyEvents"}
}
// A service as one of them: on a page of a household (null for HOME with none) or, with none given, as a business's page or a phone asks it
const ask = (name, home, service, parameters = {}) =>
    doing(
        name,
        () => {
            if (home !== undefined && !Access().enterHousehold(home)) throw new Error(name + " is not in " + home)
            return ec.service.sync().name(service).parameters(parameters).call()
        },
        0,
        "HomeCommons"
    )
const made = (list, field) =>
    Array.from(list || [], row => row[field])
        .filter(text => /hyl/i.test(text))
        .sort()
        .join()
const shownIn = (name, home) =>
    Array.from(ask(name, home, CALENDAR + "get#CalendarSetup", {ensureDefault: false}).projectionList || [])
        .filter(layer => layer.projectionId in LAYERS)
        .map(layer => layer.projectionId + (layer.shown ? " on" : " off"))
        .join()
const turn = (name, home, parameters) => ask(name, home, CALENDAR + "save#CalendarRailState", parameters)
const eventsIn = (name, home) =>
    ask(name, home, CALENDAR + "get#CalendarEvents", {start: "2030-04-28", end: "2030-05-04", projectionIds: "HYL_HOME,HYL_WORK"}).eventList
const titles = list =>
    Array.from(list || [], row => row.title)
        .sort()
        .join(" | ")
const collections = (name, home) => made(ask(name, home, DAV + "get#DavCollections").collectionList, "collectionId")
const onPhone = (name, more = {}) => ask(name, undefined, DAV + "get#DavObjects", {collectionId: "projected-HYL_HOME", ...more})
const uids = name => made(onPhone(name).objectList, "name")
const admitted = (name, home, collectionId, more = {}) =>
    ask(name, home, DAV + "get#ProjectionObjects", {collectionId, checkOnly: true, ...more}).admitted

spec({
    stepwise: true,
    setupSpec() {
        system(() => {
            for (const name of ["JONES", "LAKE", "SMITH", "BROKEN"]) organization(name, true)
            for (const name of ["BOB", "CAROL", "SAM", "GUS", "NED", "OLA"]) person(name, true)
            joins("BOB", "JONES", "Member", "ORGANIZER")
            joins("BOB", "LAKE", "Member", "MEMBER")
            joins("BOB", "BROKEN", "Member", "MEMBER")
            joins("CAROL", "JONES", "Member", "MEMBER")
            joins("SAM", "JONES", "Child", "CHILD")
            joins("GUS", "JONES", "Guest", "GUEST")
            make("moqui.security.UserGroupMember", {userGroupId: "BOSS_USERS", userId: id("BOB"), fromDate: 0})
            make("moqui.security.UserGroupMember", {userGroupId: "HOME_COMMONS", userId: id("NED"), fromDate: 0})
            make("moqui.security.UserGroupMember", {userGroupId: "HOME_CHORES", userId: id("NED"), fromDate: 0})
            make("moqui.security.UserGroupMember", {userGroupId: "HOME_COMMONS", userId: id("OLA"), fromDate: 0})
            const apps = name => rows("mantle.party.HouseholdMemberApp", {householdMemberId: memberId(name, "JONES"), appKey: "Chores"})
            for (const {householdMemberAppId} of apps("CAROL"))
                change("mantle.party.HouseholdMemberApp", {householdMemberAppId, thruDate: new Date(Date.now() - 1000)})
            // off for her in her household, whatever group somebody gives her by hand
            make("moqui.security.UserGroupMember", {userGroupId: "HOME_CHORES", userId: id("CAROL"), fromDate: 0})
            if (!apps("GUS").length)
                make("mantle.party.HouseholdMemberApp", {householdMemberId: memberId("GUS", "JONES"), appKey: "Chores", fromDate: 0})
            for (const [calendarProjectionId, values] of Object.entries(LAYERS))
                make(PROJECTION, {calendarProjectionId, title: calendarProjectionId, sequenceNum: 90, ...values})
        })
    },
    cleanupSpec() {
        system(() => {
            for (const calendarProjectionId of Object.keys(LAYERS)) call("delete#" + PROJECTION, {calendarProjectionId})
        })
    }
})

feature("home lists the layers of its apps and work the others; what is turned on or off in one changes nothing in the other", {
    when() {
        const both = () => [shownIn("BOB", JONES), shownIn("BOB")].join()
        const first = [both(), collections("BOB")]
        // a page at home turns on its own, and can neither turn on nor off one of work's
        turn("BOB", JONES, {shownProjectionId: "HYL_HOME"})
        turn("BOB", JONES, {hiddenProjectionId: "HYL_WORK"})
        const on = [both(), collections("BOB"), collections("BOB", JONES)]
        turn("BOB", undefined, {hiddenProjectionId: "HYL_WORK"})
        turn("BOB", undefined, {hiddenProjectionId: "HYL_HOME"})
        const off = [both(), collections("BOB")]
        // one that shows at first from now on stays as the person left it
        system(() => change(PROJECTION, {calendarProjectionId: "HYL_HOME", shownAtFirst: "Y"}))
        turn("BOB", JONES, {hiddenProjectionId: "HYL_HOME"})
        const left = [both(), shownIn("SAM", JONES), collections("BOB"), onPhone("BOB").error]
        turn("BOB", JONES, {shownProjectionId: "HYL_HOME"})
        return {first, on, off, left}
    },
    then({first, on, off, left}) {
        first == ["HYL_HOME off,HYL_WORK on", "projected-HYL_WORK"]
        on == ["HYL_HOME on,HYL_WORK on", "projected-HYL_HOME,projected-HYL_WORK", "projected-HYL_HOME,projected-HYL_WORK"]
        off == ["HYL_HOME on,HYL_WORK off", "projected-HYL_HOME"]
        left == ["HYL_HOME off,HYL_WORK off", "HYL_HOME on", "", "Calendar projected-HYL_HOME not found"]
    }
})

feature("a page of a household has that household's and what belongs to none, and a household is no other's to ask for", {
    when() {
        const refused = householdPartyId => admitted("BOB", JONES, "projected-HYL_HOME", {householdPartyId})
        return {
            jones: titles(eventsIn("BOB", JONES)),
            lake: titles(eventsIn("BOB", LAKE)),
            none: titles(eventsIn("BOB", null)),
            work: made(eventsIn("BOB"), "key"),
            link: Array.from(eventsIn("BOB", JONES)).find(event => event.key.endsWith("JONES")),
            asked: [JONES, LAKE, id("SMITH")].map(refused),
            outside: admitted("BOB", undefined, "projected-HYL_HOME", {householdPartyId: JONES}),
            business: admitted("BOB", JONES, "projected-HYL_WORK")
        }
    },
    then({jones, lake, none, work, link, asked, outside, business}) {
        jones == "HYL_JONES in HYL_JONES: arranges | In each of them | Own in null"
        lake == "HYL_LAKE in HYL_LAKE: arranges | In each of them | Own in null"
        none == "Own in null"
        work == ""
        link.start == "2030-05-01"
        link.end == "2030-05-02"
        link.canEdit == false
        link.url == "/qapps/Household/People/MemberDetail?householdPartyId=HYL_JONES&householdMemberId=" + memberId("BOB", "JONES")
        asked == [true, false, false]
        outside == false
        business == false
    }
})

feature("a phone has each household of the person and once what belongs to none; who has the app off, or is in none, has what is theirs", {
    when() {
        const pages = name => titles(eventsIn(name, name === "NED" || name === "OLA" ? null : JONES))
        return {
            bob: uids("BOB"),
            carol: [pages("CAROL"), collections("CAROL"), onPhone("CAROL").error],
            sam: [pages("SAM"), uids("SAM")],
            gus: [pages("GUS"), uids("GUS")],
            ned: [pages("NED"), uids("NED")],
            ola: [pages("OLA"), collections("OLA"), onPhone("OLA").error]
        }
    },
    then({bob, carol, sam, gus, ned, ola}) {
        // the household whose events fail is left out, and the others are there
        bob == "hyl-HYL_JONES.ics,hyl-HYL_LAKE.ics,hyl-both.ics,hyl-own-HYL_BOB.ics"
        carol == ["", "projected-HYL_WORK", "Calendar projected-HYL_HOME not found"]
        sam == ["HYL_JONES in HYL_JONES: does | In each of them | Own in null", "hyl-HYL_JONES.ics,hyl-both.ics,hyl-own-HYL_SAM.ics"]
        gus == ["HYL_JONES in HYL_JONES: does | In each of them | Own in null", "hyl-HYL_JONES.ics,hyl-both.ics,hyl-own-HYL_GUS.ics"]
        ned == ["Own in null", "hyl-own-HYL_NED.ics"]
        ola == ["", "projected-HYL_WORK", "Calendar projected-HYL_HOME not found"]
    }
})

feature("with no dates an owner answers from 90 days back to a year ahead, and of too many events the 1,000 nearest to now are kept", {
    when() {
        const day = days => new Date(Number(ec.user.nowTimestamp) + days * 86400000).toISOString().slice(0, 10)
        const many = ask("BOB", undefined, DAV + "get#ProjectionObjects", {collectionId: "projected-HYL_WORK"}).objectList
        const names = new Set(Array.from(many, object => object.uid))
        const own = ask("SAM", JONES, DAV + "get#ProjectionObjects", {collectionId: "projected-HYL_HOME", householdPartyId: JONES})
        return {
            window: Array.from(own.objectList)[0].event.lastModified,
            expected: [-91, -90, -89].flatMap(from => [364, 365, 366].map(thru => day(from) + day(thru))),
            size: names.size,
            farthest: [names.has("hyl-0"), names.has("hyl-1")],
            nearest: [names.has("hyl-2"), names.has("hyl-1001")]
        }
    },
    then({window, expected, size, farthest, nearest}) {
        expected.includes(window) == true
        size == 1000
        farthest == [false, false]
        nearest == [true, true]
    }
})
