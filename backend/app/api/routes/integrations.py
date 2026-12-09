from typing import Optional
from datetime import datetime, timezone
import uuid
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request, status
from fastapi.responses import RedirectResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies.auth import get_current_active_user, RoleChecker
from app.auth.schemas import AuthenticatedUser
from app.core.config import settings
from app.core.database import get_db
from app.core.security import MissingEncryptionKeyError, InvalidEncryptionKeyError
from app.models.user import User, UserRole
from app.platform.schemas.email_account import (
    ConnectPersonalGmailRequest,
    EmailAccountResponse,
    GmailAuthUrlResponse,
    GmailConnectionStatusResponse,
    GmailSyncResponse,
    SyncDurationMetrics,
)
from app.platform.services.gmail_oauth_service import GmailOAuthService
from app.platform.services.gmail_sync_service import GmailSyncService
from app.platform.services.proposal_service import ProposalService

router = APIRouter(prefix="/integrations/gmail", tags=["Integrations - Gmail"])


@router.get(
    "/authorize",
    response_model=GmailAuthUrlResponse,
    summary="Initiate Gmail OAuth authorization flow",
)
async def get_authorization_url(
    login_hint: Optional[str] = Query(None, description="Optional email address to pre-select in Google OAuth"),
    switch_account: bool = Query(False, description="Force Google account picker to connect a different email"),
    db: AsyncSession = Depends(get_db),
    current_user: AuthenticatedUser = Depends(RoleChecker([UserRole.ADMIN])),
):
    """
    Generates a Google OAuth authorization URL for the company admin
    with a durable, single-use, time-limited CSRF state token bound to the current company.
    """
    effective_hint = None if switch_account else login_hint
    if not switch_account and not effective_hint:
        try:
            user_res = await db.execute(select(User).filter(User.id == current_user.id))
            db_user = user_res.scalar_one_or_none()
            user_email = getattr(db_user, "email", None) if db_user else None
            if isinstance(user_email, str) and "@" in user_email:
                effective_hint = user_email
        except Exception:
            effective_hint = None

    try:
        if effective_hint and not switch_account:
            url, state = await GmailOAuthService.create_authorization_url(
                company_id=current_user.company_id,
                user_id=current_user.id,
                db=db,
                login_hint=effective_hint,
                select_account=False,
            )
        else:
            url, state = await GmailOAuthService.create_authorization_url(
                company_id=current_user.company_id,
                user_id=current_user.id,
                db=db,
            )
        return GmailAuthUrlResponse(authorization_url=url, state=state)
    except (MissingEncryptionKeyError, InvalidEncryptionKeyError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Gmail integration configuration error: {str(exc)}",
        )


@router.post(
    "/connect-login-email",
    summary="Connect the signed-in admin's login email directly or return pre-targeted OAuth URL",
)
async def connect_login_email(
    db: AsyncSession = Depends(get_db),
    current_user: AuthenticatedUser = Depends(RoleChecker([UserRole.ADMIN])),
):
    """
    Uses the logged-in admin's email address from their session without asking them to re-enter it.
    - If valid OAuth credentials for that email already exist in the company tenant, reactivates it immediately.
    - Otherwise, generates a Google OAuth URL pre-targeted with login_hint=<admin email>.
    """
    user_res = await db.execute(select(User).filter(User.id == current_user.id))
    db_user = user_res.scalar_one_or_none()
    admin_email = getattr(db_user, "email", None) if db_user else None
    if not isinstance(admin_email, str) or "@" not in admin_email:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Signed-in administrator email address not found.",
        )

    account = await GmailOAuthService.reconnect_existing_account(
        db=db,
        company_id=current_user.company_id,
        email_address=admin_email,
    )
    if account:
        return {
            "connected": True,
            "requires_oauth": False,
            "account": EmailAccountResponse.model_validate(account),
            "authorization_url": None,
        }

    try:
        url, state = await GmailOAuthService.create_authorization_url(
            company_id=current_user.company_id,
            user_id=current_user.id,
            db=db,
            login_hint=admin_email,
            select_account=False,
        )
        return {
            "connected": False,
            "requires_oauth": True,
            "account": None,
            "authorization_url": url,
            "state": state,
        }
    except (MissingEncryptionKeyError, InvalidEncryptionKeyError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Gmail integration configuration error: {str(exc)}",
        )


@router.get(
    "/callback",
    response_model=EmailAccountResponse,
    summary="Handle Gmail OAuth callback",
)
async def oauth_callback(
    request: Request,
    code: Optional[str] = Query(None, description="Google OAuth authorization code"),
    state: Optional[str] = Query(None, description="CSRF state token"),
    error: Optional[str] = Query(None, description="OAuth error code from Google"),
    error_description: Optional[str] = Query(None, description="OAuth error description"),
    redirect: Optional[bool] = Query(None, description="Explicitly toggle browser redirect"),
    db: AsyncSession = Depends(get_db),
):
    """
    Handles Google OAuth redirect callback:
    - Validates provider errors and missing authorization codes safely.
    - Validates and atomically consumes single-use CSRF state to prevent replay attacks.
    - Verifies user and company authorization under the membership model.
    - Exchanges authorization code for tokens.
    - Saves encrypted tokens in the database with company tenant isolation.
    - Redirects browser to frontend settings page or returns JSON for API clients.
    """
    accept = request.headers.get("accept", "")
    is_browser = False
    if redirect is True:
        is_browser = True
    elif redirect is False:
        is_browser = False
    elif "text/html" in accept or request.headers.get("sec-fetch-dest") == "document":
        is_browser = True

    frontend_base = settings.FRONTEND_URL.rstrip("/")

    def handle_error(status_code: int, detail: str, safe_error_code: str = "gmail_oauth_failed"):
        if is_browser:
            return RedirectResponse(
                url=f"{frontend_base}/integrations?error={safe_error_code}",
                status_code=status.HTTP_302_FOUND,
            )
        raise HTTPException(status_code=status_code, detail=detail)

    if error:
        safe_msg = error_description or error
        safe_code = "access_denied" if error == "access_denied" else "gmail_oauth_failed"
        return handle_error(
            status.HTTP_400_BAD_REQUEST,
            f"Google OAuth provider error: {safe_msg}",
            safe_code,
        )

    if not code or not code.strip():
        return handle_error(
            status.HTTP_400_BAD_REQUEST,
            "Authorization code is missing from Google OAuth callback.",
            "missing_code",
        )

    # Validate and atomically consume single-use state
    try:
        state_data = await GmailOAuthService.validate_and_consume_oauth_state(db=db, state=state)
    except ValueError as exc:
        return handle_error(
            status.HTTP_400_BAD_REQUEST,
            f"Invalid OAuth state: {str(exc)}",
            "invalid_state",
        )

    company_id = state_data["company_id"]

    # Exchange authorization code for tokens
    try:
        token_data = await GmailOAuthService.exchange_code_for_tokens(code)
    except ValueError as exc:
        return handle_error(
            status.HTTP_400_BAD_REQUEST,
            f"Token exchange failed: {str(exc)}",
            "token_exchange_failed",
        )

    # Fetch verified user email from Google UserInfo
    try:
        user_email = await GmailOAuthService.fetch_user_email(token_data.get("access_token", ""))
    except ValueError as exc:
        return handle_error(
            status.HTTP_400_BAD_REQUEST,
            f"Could not identify Gmail account email: {str(exc)}",
            "profile_fetch_failed",
        )

    # Persist or update account with encrypted tokens
    try:
        account = await GmailOAuthService.save_or_update_account(
            db=db,
            company_id=company_id,
            email_address=user_email,
            token_data=token_data,
        )
    except (MissingEncryptionKeyError, InvalidEncryptionKeyError) as exc:
        return handle_error(
            status.HTTP_500_INTERNAL_SERVER_ERROR,
            f"Token encryption configuration error: {str(exc)}",
            "encryption_error",
        )
    except Exception:
        return handle_error(
            status.HTTP_500_INTERNAL_SERVER_ERROR,
            "Failed to persist email account credentials.",
            "persistence_error",
        )

    if is_browser:
        return RedirectResponse(
            url=f"{frontend_base}/integrations?connected=gmail",
            status_code=status.HTTP_302_FOUND,
        )

    return account


@router.get(
    "/status",
    response_model=GmailConnectionStatusResponse,
    summary="Get current company Gmail connection status",
)
async def get_connection_status(
    db: AsyncSession = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_active_user),
):
    """
    Returns the connection status and metadata for the current company's Gmail account.
    Secrets and tokens are strictly excluded from the response.
    """
    account = await GmailOAuthService.get_company_email_account(db, current_user.company_id)
    if not account:
        return GmailConnectionStatusResponse(connected=False, account=None)

    return GmailConnectionStatusResponse(
        connected=account.is_active,
        account=EmailAccountResponse.model_validate(account),
    )


@router.post(
    "/disconnect",
    summary="Disconnect the company's Gmail account",
)
async def disconnect_account(
    db: AsyncSession = Depends(get_db),
    current_user: AuthenticatedUser = Depends(RoleChecker([UserRole.ADMIN])),
):
    """
    Disconnects (deactivates) the connected Gmail account for the company tenant.
    Restricted to company administrators.
    """
    success = await GmailOAuthService.disconnect_account(db, current_user.company_id)
    if not success:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No Gmail account connected for this company.",
        )

    return {"detail": "Gmail account disconnected successfully."}


@router.post(
    "/connect-personal",
    response_model=EmailAccountResponse,
    summary="Connect a personal or development Gmail account directly",
)
async def connect_personal_account(
    req: ConnectPersonalGmailRequest,
    db: AsyncSession = Depends(get_db),
    current_user: AuthenticatedUser = Depends(RoleChecker([UserRole.ADMIN])),
):
    """
    Connects a personal Gmail account (@gmail.com) or custom mailbox directly,
    bypassing OAuth consent friction in development and enabling immediate testing.
    Strictly forbidden in production environments.
    """
    from app.core.config import settings
    if settings.ENVIRONMENT != "development":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Direct personal Gmail connection without OAuth is only permitted in local development.",
        )

    try:
        account = await GmailOAuthService.connect_personal_account(
            db=db,
            company_id=current_user.company_id,
            email_address=req.email_address,
        )
        return account
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        )


@router.post(
    "/refresh",
    response_model=EmailAccountResponse,
    summary="Refresh Gmail access token",
)
async def refresh_token(
    db: AsyncSession = Depends(get_db),
    current_user: AuthenticatedUser = Depends(RoleChecker([UserRole.ADMIN])),
):
    """
    Refreshes the OAuth access token using the stored encrypted refresh token.
    Updates the encrypted access token and expiry in the database.
    Restricted to company administrators.
    """
    account = await GmailOAuthService.get_company_email_account(db, current_user.company_id)
    if not account or not account.is_active:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No active Gmail account connected for this company.",
        )

    try:
        refreshed_account = await GmailOAuthService.refresh_access_token(db, account)
        return refreshed_account
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        )
    except (MissingEncryptionKeyError, InvalidEncryptionKeyError) as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Token encryption configuration error: {str(exc)}",
        )


@router.post(
    "/sync",
    response_model=GmailSyncResponse,
    summary="Synchronize incoming emails from connected Gmail inbox",
)
async def sync_inbox(
    background_tasks: BackgroundTasks,
    max_messages: int = Query(20, ge=1, le=50),
    process_in_background: bool = Query(True, description="Run Stage B AI processing in background tasks after fast ingestion"),
    db: AsyncSession = Depends(get_db),
    current_user: AuthenticatedUser = Depends(RoleChecker([UserRole.ADMIN, UserRole.MEMBER])),
):
    """
    Manually triggers inbox synchronization from the company's connected Gmail account:
    - Stage A (Inbox Ingestion): Fetches new messages incrementally or via scan, normalizes, extracts attachments, and creates incoming records.
    - Stage B (Request Processing): RAG retrieval and Gemini draft generation executed in background tasks (or synchronously if requested).
    - Prevents concurrent duplicate sync runs (HTTP 409).
    """
    # Validate active email account and resolve consistent company tenant ID
    account = await GmailOAuthService.get_company_email_account(db, current_user.company_id)
    if not account or not account.is_active:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No active Gmail account connected for this company.",
        )
    target_company_id = account.company_id if account.company_id else current_user.company_id

    try:
        sync_result, created_ids = await GmailSyncService.sync_company_inbox(
            db=db,
            company_id=target_company_id,
            max_messages=max_messages,
        )
    except ValueError as exc:
        msg = str(exc)
        if "already in progress" in msg.lower():
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=msg)
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=msg)
    except RuntimeError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc))
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Inbox synchronization failed: {str(exc)}",
        )

    if process_in_background:
        # Stage B executed via BackgroundTasks: returns Stage A result immediately!
        for proposal_id in created_ids:
            background_tasks.add_task(
                ProposalService.process_proposal_bg,
                proposal_id,
                target_company_id,
            )
    else:
        # Synchronous execution for testing or batch operations
        for proposal_id in created_ids:
            await ProposalService.process_proposal_bg(
                proposal_id,
                target_company_id,
            )

    return sync_result
