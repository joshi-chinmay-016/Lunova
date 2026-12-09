from unittest.mock import MagicMock
from uuid import uuid4

from app.models.document import KnowledgeDocument
from app.models.document_chunk import DocumentChunk
from app.platform.services.retriever_service import PlatformRetriever
from intelligence.providers.mock import MockEmbeddingProvider


def test_platform_retriever_rejects_unrelated_project_substitution(monkeypatch):
    """Verify PlatformRetriever returns [] instead of unrelated project docs when queried topic is missing."""
    company_id = uuid4()
    doc_id = uuid4()
    emb = MockEmbeddingProvider()

    unrelated_text = (
        "Subscription Cancellation Agent | Project Overview. "
        "The primary objective is to build an agent that can cancel streaming subscriptions."
    )
    chunk = DocumentChunk(
        id=uuid4(),
        company_id=company_id,
        document_id=doc_id,
        chunk_index=0,
        content=unrelated_text,
        embedding=emb.embed_query(unrelated_text),
        metadata_json={"source": "Subscription_Cancellation_Agent_Project_Overview.pdf"},
    )
    doc = KnowledgeDocument(
        id=doc_id,
        company_id=company_id,
        name="Subscription_Cancellation_Agent_Project_Overview.pdf",
        status="READY",
    )

    class MockSession:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

        def execute(self, stmt):
            stmt_str = str(stmt)
            res = MagicMock()
            if "knowledge_documents" in stmt_str:
                res.scalars.return_value.all.return_value = [doc]
            else:
                res.scalars.return_value.all.return_value = [chunk]
            return res

    monkeypatch.setattr("app.platform.services.retriever_service.sync_session_maker", lambda: MockSession())

    retriever = PlatformRetriever(embedding_provider=emb)

    # 1. Unrelated query ("Ecosnap") must NOT return Subscription Cancellation Agent
    ecosnap_results = retriever.retrieve(
        "Provide project overview and objectives for Ecosnap",
        str(company_id),
    )
    assert ecosnap_results == []

    # 2. Matching query ("subscription cancellation agent") MUST still retrieve the chunk
    sub_results = retriever.retrieve(
        "Provide details on subscription cancellation agent",
        str(company_id),
    )
    assert len(sub_results) == 1
    assert sub_results[0].source_id == str(chunk.id)
    assert "Subscription Cancellation Agent" in sub_results[0].content
    assert sub_results[0].title == "Subscription_Cancellation_Agent_Project_Overview.pdf"
