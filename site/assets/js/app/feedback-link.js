/**
 * Link to the feedback form with the report context in the URL fragment.
 * A fragment is not sent to the server or in a referrer, which keeps the
 * opaque document/job ids out of request logs.
 *
 * @param {"extraction" | "audio"} stage
 * @param {string} documentId
 * @param {string} [jobId]
 * @returns {string}
 */
export function feedbackUrl(stage, documentId, jobId) {
  const params = new URLSearchParams({
    stage,
    document_id: documentId,
  });
  if (stage === "audio" && jobId) {
    params.set("job_id", jobId);
  }
  return `/feedback/#${params.toString()}`;
}
