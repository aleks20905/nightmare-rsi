export class SearchEngine {
  // TODO: implement the local search engine described in the ticket.
  // addDocument(id, { title, body }) indexes a document; removeDocument(id)
  // deletes it; search(query, { limit = 10, fuzzy = 1 }) returns
  // [{ id, score }] sorted by descending BM25 score.
  addDocument(id, { title, body } = {}) {}
  removeDocument(id) {}
  search(query, opts = {}) {
    return [];
  }
}
