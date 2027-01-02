// What the specs of HOME's calendar layers share (HomeChoreDays, HomeHouseAndCarDays), over the people of HomeBelongingFixture.js: a layer as the person's phone is answered it, and as the
// calendar's page has it in one household. The days are days from today where the household is. CC0.
function layers(kit, layerId, appKey, login) {
    const {id, doing, system, change, rows} = kit
    const base = ec.resource.script("component://mr-home/test/HomeBelongingFixture.js").belongings(kit)
    const {addDays} = ec.resource.script("component://mr-mantle/service/mantle/ledger/EntityLib.js")
    const access = () => ec.resource.script("component://mr-mantle/service/mantle/Access.js")
    const service = (name, parameters = {}) => ec.service.sync().name(name).parameters(parameters).call() || {}
    const [CALENDAR, DAV] = ["ironstone.commons.CalendarServices.", "mantle.work.CalendarDavServices."]
    const today = () => ec.resource.script("component://mr-home/service/ironstone/home/Chores.js").todayIn(id("JONES"))
    const day = days => addDays(today(), days)
    // home: undefined for a phone or a business's page, null for HOME in no household
    const ask = (name, home, body) =>
        doing(
            name,
            () => {
                if (home !== undefined && !access().enterHousehold(home && id(home))) throw new Error(name + " is not there")
                return body()
            },
            0,
            "HomeCommons"
        )
    // and in BOSS, for who works in a business: whether the calendar there offers the layer, and the phone of somebody who is in no household
    function atWork(name) {
        login(id(name), kit.PASSWORD)
        ec.artifactExecution.push("component://mr-boss/screen/Commons.xml", "AT_XML_SCREEN", "AUTHZA_VIEW", true)
        try {
            const {projectionList} = service(CALENDAR + "get#CalendarSetup", {ensureDefault: false})
            const {admitted} = service(DAV + "get#ProjectionObjects", {collectionId: "projected-" + layerId})
            return [Array.from(projectionList).some(row => row.projectionId === layerId), admitted].join()
        } finally {
            ec.message.clearErrors()
            ec.artifactExecution.pop()
            login("john.doe")
        }
    }
    // what a phone lists of it
    const listed = name =>
        Array.from(ask(name, undefined, () => service(DAV + "get#DavCollections")).collectionList)
            .filter(({collectionId}) => collectionId === "projected-" + layerId)
            .map(row => [row.name, row.readOnly, !!row.ctag].join())
            .join()
    const turn = (name, home, on = true) =>
        ask(name, home, () =>
            service(CALENDAR + "save#CalendarRailState", {[on ? "shownProjectionId" : "hiddenProjectionId"]: layerId})
        )
    // "on", "off", or "none" where the person is not offered the layer
    const offered = (name, home) => {
        const {projectionList, error} = ask(name, home, () => service(CALENDAR + "get#CalendarSetup", {ensureDefault: false}))
        const layer = Array.from(projectionList || []).find(row => row.projectionId === layerId)
        return error || (!layer ? "none" : layer.shown ? "on" : "off")
    }
    // {ctag, objects: [{uid, title, day, end, etag, entity}]} of the phone's calendar, or {error}, so many days from now
    const phone = (name, later = 0) =>
        ask(name, undefined, () => {
            if (later) ec.user.setEffectiveTime(Date.now() + later * 86400000)
            try {
                const {ctag, objectList, failed, admitted} = service(DAV + "get#ProjectionObjects", {
                    collectionId: "projected-" + layerId
                })
                if (failed || !admitted) return {error: failed ? "failed" : "not admitted"}
                const objects = Array.from(objectList, ({uid, etag, event}) => ({
                    ...{uid, etag, title: event.summary, day: event.startDate, end: event.endDate},
                    ...{entity: event.recordEntityName, more: Object.keys(event).sort().join()}
                }))
                return {ctag, objects}
            } finally {
                ec.user.setEffectiveTime(null)
            }
        })
    const titles = list =>
        Array.from(list, ({title}) => title)
            .sort()
            .join(" | ")
    const onPhone = (name, later) => {
        const {objects, error} = phone(name, later)
        return error || titles(objects)
    }
    const found = (name, title) => phone(name).objects.find(each => each.title === title) || {}
    // the events of the page in one household from one day to another
    const page = (name, home, from = -90, thru = 300) => {
        const {eventList, failedSources, error} = ask(name, home, () =>
            service(CALENDAR + "get#CalendarEvents", {start: day(from), end: day(thru), projectionIds: layerId})
        )
        if (error || Array.from(failedSources || []).length) return [{title: error || "failed"}]
        return Array.from(eventList).filter(event => event.kind === "projection")
    }
    const onPage = (...of) => titles(page(...of))
    // an app on or off for somebody, as an organizer switches it, and the right to something, as the same page does
    const app = (by, home, name, on, key = appKey) =>
        kit.as(by, "ironstone.home.AccessServices.store#MemberApp", {
            ...{householdPartyId: id(home), householdMemberId: kit.memberId(name, home), appKey: key, on}
        })
    // who holds a capability of the household no more
    const withdraw = (name, home, userPermissionId) =>
        system(() => {
            const held = {userId: id(name), organizationPartyId: id(home), userPermissionId}
            for (const {organizationPermissionId} of kit.open(rows("mantle.party.OrganizationPermission", held)))
                change("mantle.party.OrganizationPermission", {organizationPermissionId, thruDate: new Date(Date.now() - 1000)})
        })
    const leave = (name, home) =>
        kit.as("BOB", "mantle.party.HouseholdServices.end#Member", {
            ...{organizationPartyId: id(home), householdMemberId: kit.memberId(name, home), endReason: "Moved"}
        })
    return {
        ...base,
        ...{
            today,
            day,
            ask,
            atWork,
            listed,
            turn,
            offered,
            phone,
            onPhone,
            found,
            page,
            onPage,
            titles,
            app,
            withdraw,
            leave,
            service
        }
    }
}
;({layers})
