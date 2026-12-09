import re
import uuid
from typing import Dict, List, Optional, Set, Union
from sqlalchemy import select
from app.core.database import sync_session_maker
from app.models.document import KnowledgeDocument
from app.models.document_chunk import DocumentChunk
from intelligence.interfaces.retriever import Retriever
from intelligence.models.extraction import ExtractedRequirement
from intelligence.models.retrieval import RetrievedSource
from intelligence.providers.embedding import EmbeddingProvider
from intelligence.retrieval.retriever import cosine_similarity

# Generic proposal/inquiry words that should not trigger false-positive topic matches across unrelated projects
GENERIC_INQUIRY_TERMS: Set[str] = {
    "about", "additional", "all", "also", "and", "any", "appreciate", "are", "based",
    "below", "between", "brief", "but", "can", "client", "company", "complete",
    "confirm", "contact", "could", "current", "date", "dear", "deliverable",
    "deliverables", "describe", "description", "detail", "details", "did", "doc",
    "document", "documentation", "docs", "does", "email", "enterprise", "explain",
    "feature", "features", "feedback", "find", "following", "for", "from", "get",
    "give", "had", "has", "have", "hello", "help", "how", "include", "including",
    "info", "information", "inquire", "inquiries", "inquiry", "into", "its", "key",
    "know", "let", "like", "list", "looking", "lunetron", "lunova", "may", "more",
    "must", "need", "needs", "new", "not", "now", "objective", "objectives", "offer",
    "one", "only", "other", "our", "out", "over", "overview", "per", "plan",
    "plans", "platform", "please", "process", "product", "project", "projects",
    "proposal", "proposals", "provide", "question", "questions", "regarding",
    "related", "reply", "request", "requested", "requesting", "require", "required",
    "requirement", "requirements", "response", "review", "rfp", "schedule", "scope",
    "section", "send", "service", "services", "share", "sharing", "should",
    "solution", "solutions", "some", "spec", "specific", "specifically",
    "specification", "specifications", "specs", "start", "status", "submit", "such",
    "summary", "support", "system", "team", "technical", "than", "thank", "thanks",
    "that", "the", "their", "them", "then", "there", "these", "they", "this",
    "those", "time", "timeline", "timelines", "two", "understand", "update", "use",
    "used", "using", "very", "via", "was", "were", "what", "when", "where",
    "which", "who", "why", "will", "with", "work", "would", "yes", "yet", "you",
    "your",
}


class PlatformRetriever(Retriever):
    """Platform implementation of knowledge retrieval using Postgres pgvector.

    Applies strict tenant isolation, real cosine similarity computation, and
    topic/entity relevance filtering to prevent cross-project hallucinations.
    """

    def __init__(
        self,
        embedding_provider: EmbeddingProvider,
        top_k: int = 5,
        min_similarity: float = 0.55,
    ):
        self.embedding_provider = embedding_provider
        self.top_k = top_k
        self.min_similarity = min_similarity

    @staticmethod
    def _extract_topic_terms(text: str) -> List[str]:
        tokens = re.findall(r"[a-z0-9]{3,}", text.lower())
        seen: Set[str] = set()
        terms: List[str] = []
        for tok in tokens:
            if tok not in GENERIC_INQUIRY_TERMS and tok not in seen:
                seen.add(tok)
                terms.append(tok)
        return terms

    def retrieve(
        self,
        requirements: Union[List[ExtractedRequirement], str],
        company_id: str,
        top_k: Optional[int] = None,
    ) -> List[RetrievedSource]:
        limit = top_k or self.top_k
        if isinstance(requirements, str):
            query_text = requirements
        else:
            query_text = " ".join([req.text for req in requirements if getattr(req, "text", None)])

        if not query_text.strip():
            return []

        # Embed query
        query_embedding = self.embedding_provider.embed_query(query_text)

        # Ensure company_id is uuid
        try:
            cid = uuid.UUID(company_id)
        except ValueError:
            return []

        topic_terms = self._extract_topic_terms(query_text)

        sources: List[RetrievedSource] = []
        with sync_session_maker() as session:
            # Query tenant-scoped chunks ordered by pgvector cosine distance
            stmt = (
                select(DocumentChunk)
                .filter(DocumentChunk.company_id == cid)
                .order_by(DocumentChunk.embedding.cosine_distance(query_embedding))
                .limit(limit)
            )
            results = session.execute(stmt).scalars().all()

            if not results:
                return []

            # Resolve real document titles safely when available
            doc_names: Dict[uuid.UUID, str] = {}
            doc_ids = [getattr(c, "document_id", None) for c in results if getattr(c, "document_id", None)]
            if doc_ids:
                try:
                    doc_stmt = select(KnowledgeDocument).filter(
                        KnowledgeDocument.id.in_(doc_ids),
                        KnowledgeDocument.company_id == cid,
                    )
                    doc_res = session.execute(doc_stmt)
                    if hasattr(doc_res, "scalars"):
                        for doc in doc_res.scalars().all():
                            if getattr(doc, "id", None) and getattr(doc, "name", None):
                                doc_names[doc.id] = doc.name
                except Exception:
                    pass

            for rank, chunk in enumerate(results):
                chunk_text = getattr(chunk, "content", "") or ""
                meta = getattr(chunk, "metadata_json", None) or {}
                doc_id = getattr(chunk, "document_id", None)
                doc_title = (
                    doc_names.get(doc_id)
                    or meta.get("source")
                    or "Knowledge Base Document"
                )

                # Compute real cosine similarity if chunk embedding is available
                sim = 0.0
                chunk_emb = getattr(chunk, "embedding", None)
                if chunk_emb is not None:
                    try:
                        sim = cosine_similarity(list(query_embedding), list(chunk_emb))
                    except Exception:
                        sim = 0.0

                # Compute lexical topic overlap across document title + chunk content
                searchable_text = f"{doc_title} {chunk_text}".lower()
                searchable_tokens = set(re.findall(r"[a-z0-9]{2,}", searchable_text))
                matched_terms = [
                    t for t in topic_terms
                    if t in searchable_tokens or (len(t) >= 5 and t in searchable_text)
                ]
                overlap_ratio = (len(matched_terms) / len(topic_terms)) if topic_terms else 0.0

                # Relevance Gate:
                # 1) If query names specific topic terms (e.g. "ecosnap"), reject chunks that
                #    have zero topic overlap unless vector similarity is genuinely strong (>= min_similarity).
                # 2) If query has only generic terms, require reasonable semantic similarity.
                if topic_terms:
                    if not matched_terms and sim < self.min_similarity:
                        continue
                else:
                    if sim < 0.35:
                        continue

                combined_score = round(min(1.0, max(sim, overlap_ratio * 0.85 + sim * 0.25)), 4)

                source = RetrievedSource(
                    source_id=str(chunk.id),
                    chunk_id=str(chunk.id),
                    company_id=str(cid),
                    title=doc_title,
                    section=chunk_text,
                    content=chunk_text,
                    relevance_score=combined_score,
                    similarity_score=round(sim, 4),
                    metadata=meta,
                )
                sources.append(source)

        return sources
