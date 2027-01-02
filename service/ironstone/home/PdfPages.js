// What a page of HOME sends as a PDF or to print: a whole HTML document, made by the page that has what is on it (BelongingLabels.js, ChoreWeek.js, BelongingPaper.js). CC0 plus patent grant.
const L = words => ec.l10n.localize(words)
const html = value => WebUtilities.encodeHtml(String(value ?? ""))
// The fonts of print, with those that have Chinese letters
const FONTS = `Helvetica,Arial,"Noto Sans SC","Microsoft YaHei",sans-serif`
// The paper of a household, by how it counts: Letter where miles are
const isLetter = () => ec.context.get("householdContext")?.unitSystemEnumId === "HusUsCustomary"
const document = ({title, style, body}) => `<!DOCTYPE html>
<html lang="${html(String(ec.user.locale).replace("_", "-"))}"><head><meta charset="utf-8"><title>${html(title)}</title><style>
${style}
</style></head><body>${body}</body></html>`
// A page that says why there is nothing to print
const sorry = (title, words) =>
    ec.web.sendTextResponse(document({title, style: "", body: `<p>${html(words)}</p>`}), "text/html", null)
// The same where a service refused what was asked
function refused() {
    ec.message.clearErrors()
    ec.web.sendError(404, L("That is not available"))
}
// Answers a request with the document as a PDF. Where this server makes none a page says so: noPdf has its words
function sendPdf(page, {title, fileName, noPdf}) {
    try {
        ec.web.sendBytesResponse(
            ec.resource.xslFoTransform(page, null, null, "application/pdf"),
            "application/pdf",
            true,
            fileName
        )
    } catch (error) {
        ec.logger.error(`${fileName} was not made into a PDF: ${error?.message ?? error}`)
        ec.message.clearErrors()
        sorry(title, L(noPdf))
    }
}
;({html, FONTS, isLetter, document, sorry, refused, sendPdf})
