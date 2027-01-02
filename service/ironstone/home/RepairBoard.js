// Repairs as a board (plan/design-home-auto.md §8.5; screen/HomeAndAuto/Repairs/Board.xml, RepairMove.xml): the repairs that the list has for this person, in a column for each state, and a card that is
// moved. A move is one press of the repair's page, by the same service with the same rights: to start or to go on is done as the card is put there. What the page asks for, as what it waits for and
// how it went, is asked by Move on the card, which is for a keyboard and a phone too, and a card that is put there without it goes back with words that say so. CC0 plus patent grant.
const {text, textOrNull} = ec.resource.script("component://framework/service/org/moqui/ScriptLib.js")
const lib = ec.resource.script("component://mr-mantle/service/mantle/ledger/EntityLib.js")
const pages = ec.resource.script("component://mr-home/service/ironstone/home/RepairPages.js")
const {says, call, ofPage} = ec.resource.script("component://mr-home/service/ironstone/home/PlacePages.js")
const mantle = ec.resource.script("component://mr-mantle/service/mantle/work/HouseholdRepairs.js")
const acts = ec.resource.script("component://mr-home/service/ironstone/home/Repairs.js")
const L = words => ec.l10n.localize(words)
const here = () => ec.context.get("householdPartyId")
const COLUMNS = ["toDo", "working", "waiting", "done"]
// As many cards as somebody looks through, and the days that what is done stays
const MOST = 200
const DONE_MOST = 20
const DONE_DAYS = 30

// ===== the cards =====
// A card's key: what the repair is and how it was when the page read it
const keyOf = ({workEffortId, requestId, revision}) =>
    (workEffortId ? ["w", workEffortId] : ["r", requestId]).concat(revision).join("-")
function idsOf(key) {
    const [, kind, id, revision] = /^([wr])-(.+)-([^-]*)$/.exec(text(key)) || []
    return {ids: kind === "w" ? {workEffortId: id} : {requestId: id || null}, revision}
}
function find(asked) {
    const of = {isMine: asked.isMine, words: asked.words, assetId: asked.assetId, facilityId: asked.facilityId}
    const open = pages.find({...of, show: "open", pageSize: MOST})
    const ended = pages.find({...of, show: "done", pageSize: DONE_MOST})
    const since = Number(ec.user.nowTimestamp) - DONE_DAYS * 86400000
    const isShown = ({state, endedAt}) => state === "done" && Number(endedAt) > since
    const more = open.repairListCount - open.repairList.length
    return {
        ...open,
        repairList: [...open.repairList, ...ended.repairList.filter(isShown)].map(row => ({
            ...row,
            repairKey: keyOf(row),
            stoodText: pages.joined([row.sinceText, row.waitText || row.howText])
        })),
        isFiltered: ["words", "assetId", "facilityId"].some(name => text(asked[name])) || asked.isMine === "Y",
        columns: COLUMNS,
        columnLabels: Object.fromEntries(COLUMNS.map(state => [state, pages.stateWords(state).stateText])),
        moreText: more > 0 ? says("${count} more are in the list.", {count: ec.l10n.format(more, "#,##0")}) : null
    }
}

// ===== a move =====
// What one's own moves made of a repair since the page read it: the page keeps the key of then, as it is not drawn again for a move of its own
const MINE = "home.repairBoard"
const moved = () => JSON.parse(text(ec.web?.sessionAttributes?.get(MINE)) || "{}")
function keep(id, was, now) {
    const kept = Object.entries(moved()).filter(([each]) => each !== id)
    ec.web?.sessionAttributes?.put(MINE, JSON.stringify(Object.fromEntries([...kept.slice(-49), [id, {was, now}]])))
}
const idOf = ids => ids.workEffortId || ids.requestId
const revisionNow = (ids, revision) => {
    const mine = moved()[idOf(ids)]
    return mine?.was === revision ? mine.now : revision
}
const refuse = words => void ec.message.addError(L(words))
// toState: the column. Every answer but a move that is done is a refusal, which puts the card back
function move({repairKey, toState}) {
    const {ids, revision} = idsOf(repairKey)
    let repair
    try {
        repair = mantle.read(ids, here())
    } catch (error) {
        if (!lib.reasonCode(error)) throw error
        return refuse("That is not available")
    }
    const can = acts.may(repair)
    if (can.state === text(toState)) return
    const expectedRevision = revisionNow(ids, revision)
    const isWaiting = can.state === "waiting"
    // one that waits goes back to where it waited from
    const isBegun = repair.order?.holdFromStatusId === "WeInProgress"
    const verb = {
        toDo: isWaiting && !isBegun ? "goOn" : null,
        working: isWaiting ? "goOn" : "start",
        waiting: "wait",
        done: "finish"
    }[text(toState)]
    // somebody was faster: what is so now goes before what may be done
    const turned = acts.turned(repair, verb, expectedRevision)
    if (turned) return void ec.message.addError(turned)
    if (!can.isOpen) return refuse("This is over. Open it to see what was done")
    if (!verb) return refuse("What was started does not go back to To do. It can wait for something")
    if (!can[verb]) return refuse(why(can, verb))
    if (verb === "wait") return refuse("Say what it waits for: press Move on the card")
    if (verb === "finish") return refuse("Say how it went: press Move on the card, then Done")
    let out = pages.act(verb, {...ids, expectedRevision}, true)
    if (ec.message.hasError()) return
    if (isWaiting && !isBegun && text(toState) === "working") {
        out = pages.act("start", {...ids, expectedRevision: out.revision}, true)
        if (ec.message.hasError()) return
    }
    keep(idOf(ids), revision, out.revision)
}
function why(can, verb) {
    if (can.isFree && verb !== "finish")
        return can.take
            ? "Nobody has this yet. Press Move on the card, then I'll do it"
            : "Nobody has this yet. Somebody has to take it first"
    return {
        start: "Only who does this repair starts it",
        goOn: "Only who does this repair goes on with it",
        wait: "Only who does this repair says what it waits for",
        finish: "Only who does this repair says that it is done"
    }[verb]
}
// RepairMove: one repair as its page has it, read as Move is pressed
function cardOf({requestId, workEffortId}) {
    const page = pages.repairOf({requestId: textOrNull(requestId), workEffortId: textOrNull(workEffortId)})
    const can = page.can || {}
    return {...page, mayMove: ["take", "start", "goOn", "wait", "finish"].some(name => can[name])}
}

;({find, move, cardOf, keyOf})
