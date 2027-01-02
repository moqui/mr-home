// The layer House & car of a calendar (plan/design-home-auto.md §1.3; service/ironstone/home/CalendarLayerEvents.js): which repairs, care and papers of vehicles each person has there, as the pages of Home & Auto
// show them to that person, each on its day and by its name alone, and what stays one event from one sync to the next. What every layer does is HomeCalendarLayers. Bob organizes the Jones household, Carol is
// in it and organizes the Smiths', Sam is a child with Home & Auto who may do repairs that are given to him, Leo is one without the app, and Gus is a guest. Run: ./moq test mr-home --spec HomeHouseAndCarDays
const kit = ec.resource.script("component://mr-home/test/HomeSpecLib.js").lib({prefix: "HDR", call, login, signedInAgo})
const {id, make, rows, system} = kit
const {at, store, reported, presses, setUp} = ec.resource.script("component://mr-home/test/HomeRepairFixture.js").repairing(kit)
const {day, atWork, turn, offered, listed, phone, onPhone, found, page, onPage, withdraw, leave} = ec.resource
    .script("component://mr-home/test/HomeLayerFixture.js")
    .layers(kit, "HomeHouseAndCar", "HomeAndAuto", login)
const [CARE, PAPER, ORDER] = [
    "mantle.work.CarePlanServices.",
    "mantle.product.maintenance.AssetRegistration",
    "mantle.work.maintenance.MaintenanceWorkOrder"
]
const YEAR = {intervalQuantity: 12, intervalUomId: "TF_mon"}
const plan = (name, more) => store("BOB", CARE + "store#CarePlan", {name, ...more}).maintenanceScheduleId
const pressPlan = (verb, maintenanceScheduleId, more = {}) => {
    const {plan} = store("BOB", CARE + "get#CarePlan", {maintenanceScheduleId})
    return store("BOB", CARE + verb + "#CarePlan", {maintenanceScheduleId, expectedRevision: plan.revision, ...more})
}
const paper = (description, days, more = {}) =>
    store("BOB", "store#AssetPaper", {
        ...{assetId: at.car, description, registrationTypeEnumId: "ArtOther", thruDay: days == null ? "" : day(days)},
        ...{operationKey: "hdr-" + description, ...more}
    }).assetRegSeqId
const reading = (meterValue, days) =>
    store("BOB", "record#AssetReading", {assetId: at.car, meterValue: String(meterValue), readingDay: day(days)})
// a repair that Bob planned, for himself or for somebody
function repair(summary, days, who = {}, by = "BOB") {
    const ids = reported(by, summary, {details: "The neighbor broke it"})
    const out = presses("BOB", "take#Repair", ids, {...who, ...(days == null ? {} : {day: day(days)})})
    if (out.error) throw new Error(out.error)
    return out.workEffortId
}
const person = name => ({who: "person", partyId: id(name)})

spec({
    stepwise: true,
    setupSpec() {
        setUp()
        at.car = store("BOB", "store#Belonging", {
            ...{assetName: "Red <i>car</i>", classEnumId: "AsClsPassengerVeh", operatorPartyId: id("CAROL")}
        }).assetId
        reading(1000, -60)
        reading(1500, -30)
        at.door = repair("Door of the oven", 3)
        at.lamp = repair("Lamp", 4, person("SAM"))
        // reported by Sam, whose own work it is not, and one that is for no day
        at.glass = repair("Glass", 5, {}, "SAM")
        repair("Shelf", null)
        reported("BOB", "Smell")
        at.service = plan("Service", {assetId: at.car, ...YEAR, firstDueDay: day(40), meterIntervalQuantity: "15000"})
        // by the meter alone: one that may be reached some day, and one that was
        at.tires = plan("Tires", {assetId: at.car, meterIntervalQuantity: "9000", lastDoneDay: day(-60), lastDoneReading: "1000"})
        at.oil = plan("Oil", {assetId: at.car, meterIntervalQuantity: "400", lastDoneDay: day(-60), lastDoneReading: "1000"})
        at.insurance = paper("Insurance", 20, {registrationNumber: "POLICY-77"})
        at.permit = paper("Permit", 10)
        paper("Manual", null)
    }
})

feature("it is offered to who has Home & Auto, off until they turn it on, and then a phone lists it", {
    when() {
        const first = ["BOB", "SAM", "LEO", "GUS"].map(name => offered(name, "JONES"))
        const before = listed("BOB")
        turn("BOB", "JONES")
        return {first, before, after: listed("BOB"), none: ["LEO", "GUS"].map(name => phone(name).error)}
    },
    then({first, before, after, none}) {
        first == ["off", "off", "none", "none"]
        before == ""
        after == "House & car,true,true"
        none == ["not admitted", "not admitted"]
    }
})

feature("each has what the pages show them: a child what they were given and the papers, and not what they only reported", {
    when() {
        const papers = "Insurance of Red <i>car</i> ends | Lamp | Permit of Red <i>car</i> ends"
        return {
            papers,
            pages: ["BOB", "CAROL", "SAM"].map(name => onPage(name, "JONES")),
            phones: ["BOB", "SAM"].map(name => onPhone(name)),
            smiths: onPage("CAROL", "SMITH"),
            others: atWork("ADA")
        }
    },
    then({papers, pages, phones, smiths, others}) {
        pages[0] ==
            "Door of the oven | Glass | Insurance of Red <i>car</i> ends | Lamp | " +
                "Oil · Red <i>car</i> | Permit of Red <i>car</i> ends | Service · Red <i>car</i>"
        pages[1] == pages[0]
        pages[2] == papers
        phones == [pages[0], papers]
        smiths == ""
        others == "false,false"
    }
})

feature("an event is a whole day with a name alone, and leads to the repair or the vehicle", {
    when() {
        const {objects} = phone("BOB")
        const days = title => objects.filter(each => each.title.startsWith(title)).map(each => [each.day, each.end].join())
        const urls = page("BOB", "JONES").map(({title, url}) => [title.split(" ")[0], url])
        return {
            days: ["Door", "Service", "Oil", "Insurance"].flatMap(days),
            fields: Array.from(new Set(objects.map(each => each.more))),
            said: JSON.stringify(objects),
            urls: Object.fromEntries(urls)
        }
    },
    then({days, fields, said, urls}) {
        days ==
            [
                [3, 4],
                [40, 41],
                [-30, -29],
                [20, 21]
            ].map(pair => pair.map(each => day(each)).join())
        fields == ["allDay,endDate,recordEntityName,recordId,startDate,summary,uid"]
        said.includes("POLICY-77") == false
        said.includes("neighbor") == false
        urls.Door == `/qapps/HomeAndAuto/Repairs/RepairDetail?householdPartyId=${id("JONES")}&workEffortId=${at.door}`
        urls.Insurance ==
            `/qapps/HomeAndAuto/Vehicles/VehicleDetail/Papers?householdPartyId=${id("JONES")}&assetId=${at.car}&paperId=${at.insurance}`
        // the page of a care plan, where this server has one
        urls.Service ==
            (rows("moqui.maps.MapRoute", {routeKey: "page.carePlan"}).length
                ? `/qapps/HomeAndAuto/Care/CarePlanDetail?householdPartyId=${id("JONES")}&carePlanId=${at.service}`
                : null)
    }
})

feature(
    "nothing changes with the days that pass, a start or a new reading, and a care plan is one event before and after its work is made",
    {
        when() {
            const tags = ({ctag, objects}) => [ctag, ...objects.map(each => each.uid + each.etag)].join()
            const first = phone("BOB")
            const later = phone("BOB", 15)
            presses("BOB", "start#Repair", {workEffortId: at.door})
            // the day that the meter may reach 10,000 is another now
            reading(1510, 0)
            const quiet = phone("BOB")
            const before = found("BOB", "Service · Red <i>car</i>")
            system(() =>
                ec.resource.script("component://mr-mantle/service/mantle/work/MaintenancePlans.js").execute("runJob", {})
            )
            const oil = found("BOB", "Oil · Red <i>car</i>")
            return {
                same: [later, quiet].map(each => tags(each) === tags(first)),
                before: before.uid,
                oil: [oil.uid, oil.entity, rows(ORDER, {maintenanceScheduleId: at.oil}).length],
                count: phone("BOB").objects.length === first.objects.length
            }
        },
        then({same, before, oil, count}) {
            same == [true, true]
            before == "care-" + at.service
            oil == ["care-" + at.oil, "mantle.work.effort.WorkEffort", 1]
            count == true
        }
    }
)

feature("a repair that moves is the same event on another day; what is done, dropped, renewed, ended or paused goes", {
    when() {
        const {uid} = found("BOB", "Glass")
        // more than a year ahead
        presses("BOB", "take#Repair", {workEffortId: at.glass}, {...person("CAROL"), day: day(400)})
        const far = onPhone("BOB")
        presses("BOB", "take#Repair", {workEffortId: at.glass}, {...person("CAROL"), day: day(8)})
        const moved = found("BOB", "Glass")
        presses("BOB", "finish#Repair", {workEffortId: at.door}, {outcomeEnumId: "MoutRepaired"})
        presses("BOB", "drop#Repair", {workEffortId: at.lamp}, {reasonEnumId: "McrNotNeeded"})
        pressPlan("complete", at.oil, {meterValue: "1510"})
        pressPlan("pause", at.service)
        paper("Insurance", 385, {renewsAssetRegSeqId: at.insurance, operationKey: "hdr-renewed"})
        store("BOB", "end#AssetPaper", {
            ...{assetId: at.car, assetRegSeqId: at.permit},
            expectedRevision: String(Number(rows(PAPER, {assetId: at.car, assetRegSeqId: at.permit})[0].lastUpdatedStamp))
        })
        return {uid, moved, far, left: onPhone("BOB"), sam: onPhone("SAM"), next: onPage("BOB", "JONES", 380, 390)}
    },
    then({uid, moved, far, left, sam, next}) {
        far.includes("Glass") == false
        moved.uid == uid
        moved.day == day(8)
        left == "Glass"
        sam == ""
        next == "Insurance of Red <i>car</i> ends"
    }
})

feature(
    "who may not see belongings has no papers, also of the vehicle that they drive, and who may not see repairs none of those nor of the care",
    {
        when() {
            pressPlan("resume", at.service)
            paper("Inspection", 30)
            const all = onPage("CAROL", "JONES", 0, 60)
            withdraw("CAROL", "JONES", "MAINTENANCE_RESOURCE_VIEW")
            const noThings = onPage("CAROL", "JONES", 0, 60)
            withdraw("CAROL", "JONES", "MAINTENANCE_VIEW")
            // she has one herself
            const given = onPage("CAROL", "JONES", 0, 60)
            // a guest has nothing of it, also where the app was left on for them
            system(() => {
                make("mantle.party.HouseholdMemberApp", {
                    ...{householdMemberId: kit.memberId("GUS", "JONES"), appKey: "HomeAndAuto"},
                    fromDate: 0
                })
                // nor by a right that no page gives a guest
                const held = {organizationPartyId: id("JONES"), userPermissionId: "MAINTENANCE_RESOURCE_VIEW"}
                make("mantle.party.OrganizationPermission", {
                    ...{organizationPermissionId: id("GUSVIEW"), userId: id("GUS"), fromDate: 0},
                    ...held
                })
            })
            const guest = [offered("GUS", "JONES"), onPhone("GUS")]
            const error = leave("CAROL", "JONES").error
            return {all, noThings, given, guest, error, left: onPhone("CAROL")}
        },
        then({all, noThings, given, guest, error, left}) {
            all == "Glass | Inspection of Red <i>car</i> ends | Service · Red <i>car</i>"
            noThings == "Glass | Service · Red <i>car</i>"
            given == "Glass"
            guest == ["off", ""]
            error == undefined
            left == ""
        }
    }
)
