// A week of the household's chores as a grid, people down and days across (plan/design-home-auto.md §4.8 Everyone, §13 Chore week; screen/HomeAndAuto/Chores/Everyone.xml), on the page and as a PDF for
// the fridge. Mantle's find#ChoreDays says what is to do on each day and whose it is then, for what this person sees. The page shows what was done as the list does, on its day and not by person, and the PDF
// says nothing of it. CC0 plus patent grant.
const lib = ec.resource.script("component://mr-mantle/service/mantle/ledger/EntityLib.js")
const {text, unique} = ec.resource.script("component://framework/service/org/moqui/ScriptLib.js")
const {weekOf} = ec.resource.script("component://mr-mantle/service/mantle/work/ChoreRule.js")
const {weekStartOf} = ec.resource.script("component://mr-mantle/service/mantle/party/Households.js")
const words = ec.resource.script("component://mr-home/service/ironstone/home/Chores.js")
const print = ec.resource.script("component://mr-home/service/ironstone/home/PdfPages.js")
const {html} = print
const L = text => ec.l10n.localize(text)
const says = (text, values) => ec.resource.expand(text, "", values)
const CHORES = "mantle.work.ChoreServices."
const call = (name, parameters) =>
    ec.service
        .sync()
        .name(CHORES + name)
        .parameters(parameters)
        .call() || {}
const [ANYONE, ANY_TIME, NEXT] = ["anyone", "any", "next"]

// The seven days of this week of the household or of the next one
function daysOf(householdPartyId, week) {
    const today = words.todayIn(householdPartyId)
    const first = lib.addDays(weekOf(today, weekStartOf(householdPartyId)), week === NEXT ? 7 : 0)
    return {today, days: Array.from({length: 7}, (_, at) => lib.addDays(first, at))}
}
// What one cell says of a chore: {choreId, name, more}
const lineOf = ({choreId, choreName, dueTime, dueDate, isLate, isReady}, today) => ({
    ...{choreId, name: choreName, time: words.timeText(dueTime)},
    more: [
        // a day that is over is said on the page, and the paper has the day itself
        isLate ? words.dueText({dueDate, isLate}, today) : words.timeText(dueTime),
        isReady ? L("Ready to look at") : null
    ].filter(Boolean)
})
// {days: [{day, name, date, isToday, isOver}], rows: [{key, name, cells: [[line]]}], done, hasAnyTime, filters, ...}: a cell for each day, and a last one for what has no day where there is anything
function week({householdPartyId, who, place, week: asked}) {
    const isNext = text(asked) === NEXT
    const {today, days} = daysOf(householdPartyId, isNext ? NEXT : null)
    const [first, last] = [days[0], days[6]]
    const {dayList, isCut} = call("find#ChoreDays", {fromDate: first, thruDate: last})
    const all = Array.from(dayList || [])
    const [whoKey, placeKey] = [text(who), text(place)]
    const isHere = time => !placeKey || time.placeName === placeKey
    const times = all.filter(isHere)
    const hasAnyTime = times.some(({day}) => !day)
    const keys = [...days, ...(hasAnyTime ? [ANY_TIME] : [])]
    const rowOf = (key, name, isTheirs) => ({
        ...{key, name},
        cells: keys.map(day =>
            times.filter(time => isTheirs(time) && (time.day || ANY_TIME) === day).map(time => lineOf(time, today))
        )
    })
    const people = list => {
        const names = new Map(list.flatMap(time => Array.from(time.personList, ({partyId, name}) => [partyId, name])))
        return Array.from(names, ([key, name]) => ({key, name})).sort((a, b) => a.name.localeCompare(b.name))
    }
    const rows = [
        ...people(times).map(({key, name}) =>
            rowOf(key, name, time => Array.from(time.personList).some(({partyId}) => partyId === key))
        ),
        rowOf(ANYONE, L("Anyone"), time => time.isForAnyone)
    ].filter(row => row.cells.some(cell => cell.length) && (!whoKey || row.key === whoKey))
    const done = isNext || whoKey ? [] : doneIn(first, today, isHere)
    const filters = {
        who: [
            ...people(all).map(({key, name}) => ({key, text: name})),
            ...(all.some(time => time.isForAnyone) ? [{key: ANYONE, text: L("Anyone")}] : [])
        ],
        place: unique(all.map(time => time.placeName).filter(Boolean))
            .sort((a, b) => a.localeCompare(b))
            .map(name => ({key: name, text: name}))
    }
    const isFiltered = !!(whoKey || placeKey)
    return {
        ...{isNext, rows, hasAnyTime, filters, isFiltered, isCut: !!isCut},
        days: keys.map(day => (day === ANY_TIME ? {day, name: L("Any time"), date: ""} : dayOf(day, today))),
        doneRow: done.length ? {name: L("Done"), cells: keys.map(day => done.filter(line => line.day === day))} : null,
        isEmpty: !rows.length && !done.length,
        hasFilters: isFiltered || filters.who.length > 1 || filters.place.length > 0,
        filterText: [filters.who.find(({key}) => key === whoKey)?.text, placeKey].filter(Boolean).join(", "),
        // what comes some time after it was last done, and may come again before the week is over
        hasUnknown: times.some(
            ({scheduleEnumId, day, personList, isForAnyone}) =>
                scheduleEnumId === "ChsAfterDone" &&
                day &&
                (!whoKey || (isForAnyone ? [{partyId: ANYONE}] : Array.from(personList)).some(({partyId}) => partyId === whoKey))
        ),
        titleText: spanText(first, last, today)
    }
}
const spanText = (first, last, today) =>
    first === last
        ? words.dateText(first, today)
        : says("${first} to ${last}##Days", {first: words.dateText(first, today), last: words.dateText(last, today)})
const dayOf = (day, today) => ({
    ...{day, name: words.written(day, "EEE"), date: words.dateText(day, today)},
    ...{isToday: day === today, isOver: day < today}
})
// What was done, skipped or passed from a day through today, each on its day with who did it, as the list of Everyone has it
function doneIn(first, today, isHere) {
    const {occurrenceList} = call("find#ChoreOccurrences", {doneFromDate: first, doneThruDate: today, pageNoLimit: true})
    return Array.from(occurrenceList || [])
        .filter(isHere)
        .map(time => ({
            ...{choreId: time.choreId, name: time.choreName, day: words.nearest(time.doneDay, first, today)},
            more: [time.state === "passed" ? words.stateOf(time).stateText : words.doneByText(time)].filter(Boolean)
        }))
}

// ===== the page =====
// The grid as the page has it: a table that scrolls sideways with the names staying, each chore a link to its page. On a phone the days that are over are left out, as the list has them
function table({days, rows, doneRow}) {
    const isApp = sri.getRenderMode() === "qvt"
    const base = sri
        .buildUrl("//Chores/ChoreDetail")
        .addParameters({householdPartyId: ec.context.get("householdPartyId"), choreId: null})
        .getUrlWithParams()
    const link = isApp ? "m-link" : "a"
    const line = ({choreId, name, more}) =>
        `<div class="q-py-xs"><${link} href="${html(`${base}${base.includes("?") ? "&" : "?"}choreId=${encodeURIComponent(choreId)}`)}">${html(name)}</${link}>` +
        more.map(each => `<div class="text-caption m-muted">${html(each)}</div>`).join("") +
        "</div>"
    const phone = at => (days[at].isOver ? " gt-xs" : "")
    const stays = `style="position:sticky;left:0;z-index:1;background:var(--m-panel-bg, #fff);width:8rem;min-width:6.5rem;max-width:8rem;white-space:normal;overflow-wrap:anywhere"`
    const head = days
        .map(
            ({name, date, isToday}, at) =>
                `<th scope="col" class="text-left${phone(at)}"${isToday ? ` aria-current="date"` : ""} style="min-width:7rem"><div class="${isToday ? "text-weight-bold text-primary" : ""}">${html(name)}</div><div class="text-weight-regular">${html(date)}</div></th>`
        )
        .join("")
    const body = [...rows, ...(doneRow ? [doneRow] : [])]
        .map(
            ({name, cells}) =>
                `<tr><th scope="row" class="text-left" ${stays}>${html(name)}</th>${cells
                    .map(
                        (lines, at) =>
                            `<td class="text-left${phone(at)}" style="vertical-align:top;white-space:normal;overflow-wrap:anywhere">${lines.map(line).join("")}</td>`
                    )
                    .join("")}</tr>`
        )
        .join("")
    const inside = `<thead><tr><td ${stays}></td>${head}</tr></thead><tbody>${body}</tbody>`
    return isApp
        ? `<q-markup-table flat bordered dense separator="cell" wrap-cells>${inside}</q-markup-table>`
        : `<table border="1">${inside}</table>`
}
// The same for a terminal, day by day: [{title, lines: [{choreId, text}]}]
const byDay = ({days, rows, doneRow}) =>
    days
        .map(({name, date, isOver}, at) => ({
            title: [name, date].filter(Boolean).join(", "),
            lines: [...(isOver ? [] : rows), ...(doneRow ? [doneRow] : [])].flatMap(row =>
                row.cells[at].map(({choreId, name: choreName, more}) => ({
                    choreId,
                    text: [`${row.name}: ${choreName}`, ...more].join(" · ")
                }))
            )
        }))
        .filter(({lines}) => lines.length)

// ===== the PDF =====
// About as many lines of a cell as a page has room for with its head, and as many letters as a line of it has, where a Chinese one is as wide as two
const PAPER_LINES = 24
const PAPER_LETTERS = 15
const linesOf = ({name, time}) =>
    Math.ceil(
        Array.from(name + (time ? " " + time : "")).reduce((sum, letter) => sum + (letter > "\u2e7f" ? 2 : 1), 0) / PAPER_LETTERS
    )
// The cells of somebody in as many rows as they need, each with their name, as a row stays whole on a page
function rowsOf({name, cells}) {
    const parts = cells.map(lines => {
        const cut = [[]]
        let count = 0
        for (const line of lines) {
            if (count && count + linesOf(line) > PAPER_LINES) {
                cut.push([])
                count = 0
            }
            cut[cut.length - 1].push(line)
            count += linesOf(line)
        }
        return cut
    })
    return Array.from({length: Math.max(...parts.map(cut => cut.length))}, (_, at) => ({
        name,
        cells: parts.map(cut => cut[at] || [])
    }))
}
// Black on white, on its side: the days that are not over, with names, chores and times, and nothing of what is late or was done
function paper(asked) {
    const {householdPartyId} = asked
    const page = week(asked)
    const name = ec.context.get("householdContext")?.householdName || ""
    const shown = page.days.map((day, at) => ({...day, at})).filter(({isOver}) => !isOver)
    const dated = shown.filter(({day}) => day !== ANY_TIME)
    const days = spanText(dated[0].day, dated[dated.length - 1].day, words.todayIn(householdPartyId))
    const title = says("Chores of ${household}, ${days}", {household: name, days})
    const line = ({name: choreName, time}) => `<div>${html(choreName)}${time ? ` <i>${html(time)}</i>` : ""}</div>`
    const width = (100 - 13) / shown.length
    return {
        title,
        fileName: `chores-${dated[0].day}.pdf`,
        page: print.document({
            title,
            style: `@page{size:${print.isLetter() ? "letter" : "A4"} landscape;margin:10mm}
body{margin:0;background:#fff;color:#000;font:${page.rows.length > 5 ? 8.5 : 10}pt ${print.FONTS}}
h1{font-size:14pt;margin:0 0 3mm}
table{width:100%;table-layout:fixed;border-collapse:collapse}
thead{display:table-header-group}
tr{break-inside:avoid}
th,td{border:0.3mm solid #000;padding:1.2mm;text-align:left;vertical-align:top;overflow-wrap:anywhere}
th span{display:block;font-weight:normal}
td div+div{margin-top:1.2mm}
i{font-style:normal;white-space:nowrap}`,
            body: `<h1>${html(title)}</h1>${page.filterText ? `<p>${html(page.filterText)}</p>` : ""}${
                page.isCut ? `<p>${html(L("Not all chores are here: there are too many for one week of paper."))}</p>` : ""
            }${
                page.rows.length
                    ? `<table><colgroup><col style="width:13%">${shown.map(() => `<col style="width:${width.toFixed(2)}%">`).join("")}</colgroup><thead><tr><th></th>${shown
                          .map(day => `<th>${html(day.name)}<span>${html(day.date)}</span></th>`)
                          .join("")}</tr></thead><tbody>${page.rows
                          .map(row => ({...row, cells: row.cells.map((cell, at) => (page.days[at].isOver ? [] : cell))}))
                          .flatMap(rowsOf)
                          .map(
                              row =>
                                  `<tr><th>${html(row.name)}</th>${shown.map(({at}) => `<td>${row.cells[at].map(line).join("")}</td>`).join("")}</tr>`
                          )
                          .join("")}</tbody></table>`
                    : `<p>${html(L("Nothing to do this week."))}</p>`
            }${page.hasUnknown ? `<p>${html(L("A chore that comes some time after it was last done is here for its next day alone."))}</p>` : ""}`
        })
    }
}
function sendPdf(asked) {
    const {title, fileName, page} = paper(asked)
    // a household that is not theirs, or not any more: there is no paper of it
    if (ec.message.hasError()) return print.refused()
    print.sendPdf(page, {title, fileName, noPdf: "This server makes no PDF now."})
}
;({week, table, byDay, paper, rowsOf, sendPdf, daysOf})
