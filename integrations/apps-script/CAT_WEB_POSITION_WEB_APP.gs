/** Read-only public position feed. This path never advances, commits, or sends. */
function doGet(e) {
  const now = Date.now();
  let snapshot;
  if (e?.pathInfo) {
    snapshot = catWebUnavailable_(now);
  } else {
    try {
      snapshot = catWebReadCommittedPositionFeed_();
    } catch (error) {
      // Keep internal errors and checkpoint metadata out of the public response.
      snapshot = catWebUnavailable_(Date.now());
      console.error('CAT_WEB_POSITION_READ_FAILED ' + String(error).slice(0, 120));
    }
  }
  return ContentService.createTextOutput(JSON.stringify(snapshot))
    .setMimeType(ContentService.MimeType.JSON);
}
