from typing import Any

import httpx

from omnimarket_sdk.models import (
    AlertItem,
    AuthResponse,
    CompetitorCheckResult,
    CompetitorWatchItem,
    CopilotResponse,
    HealthResponse,
    OverviewResponse,
    ProductItem,
    UnitEconResult,
)


class OmniMarketAPIError(Exception):
    def __init__(self, status_code: int, detail: str, response_body: Any = None) -> None:
        self.status_code = status_code
        self.detail = detail
        self.response_body = response_body
        super().__init__(f"OmniMarket API error {status_code}: {detail}")


def _extract_items(payload: Any) -> list[dict[str, Any]]:
    if isinstance(payload, list):
        return payload
    if isinstance(payload, dict):
        for key in ("items", "data", "results"):
            if isinstance(payload.get(key), list):
                return payload[key]
    return []


class OmniMarketClient:
    def __init__(
        self,
        base_url: str = "http://127.0.0.1:8000",
        api_key: str | None = None,
        access_token: str | None = None,
        transport: httpx.BaseTransport | None = None,
        timeout: float = 30.0,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        self.access_token = access_token
        self._client = httpx.Client(
            base_url=self.base_url,
            transport=transport,
            timeout=timeout,
        )

    def __enter__(self) -> "OmniMarketClient":
        return self

    def __exit__(self, exc_type: Any, exc_val: Any, exc_tb: Any) -> None:
        self.close()

    def close(self) -> None:
        self._client.close()

    def _auth_headers(self) -> dict[str, str]:
        headers: dict[str, str] = {}
        if self.api_key:
            headers["X-API-Key"] = self.api_key
        elif self.access_token:
            headers["Authorization"] = f"Bearer {self.access_token}"
        return headers

    def _request(
        self,
        method: str,
        path: str,
        *,
        params: dict[str, Any] | None = None,
        json_body: dict[str, Any] | None = None,
        authenticated: bool = True,
    ) -> Any:
        headers = self._auth_headers() if authenticated else {}
        clean_params = {k: v for k, v in (params or {}).items() if v is not None}
        response = self._client.request(
            method=method,
            url=path,
            params=clean_params or None,
            json=json_body,
            headers=headers,
        )
        if response.status_code >= 400:
            body: Any = None
            detail = response.text
            try:
                body = response.json()
                if isinstance(body, dict) and "detail" in body:
                    detail = str(body["detail"])
            except ValueError:
                pass
            raise OmniMarketAPIError(
                status_code=response.status_code,
                detail=detail,
                response_body=body,
            )
        if not response.content:
            return None
        return response.json()

    def health(self) -> HealthResponse:
        data = self._request("GET", "/health", authenticated=False)
        return HealthResponse.model_validate(data)

    def demo_login(self) -> AuthResponse:
        data = self._request("POST", "/api/v1/auth/demo", authenticated=False)
        auth = AuthResponse.model_validate(data)
        self.access_token = auth.access_token
        return auth

    def overview(self, days: int = 30, store_id: int | str | None = None) -> OverviewResponse:
        data = self._request(
            "GET",
            "/api/v1/analytics/overview",
            params={"days": days, "store_id": store_id},
        )
        return OverviewResponse.model_validate(data)

    def products(
        self,
        search: str | None = None,
        store_id: int | str | None = None,
        marketplace: str | None = None,
    ) -> list[ProductItem]:
        data = self._request(
            "GET",
            "/api/v1/products",
            params={"search": search, "store_id": store_id, "marketplace": marketplace},
        )
        return [ProductItem.model_validate(item) for item in _extract_items(data)]

    def calc_unit_economics(
        self,
        price_rub: float,
        cost_rub: float,
        commission_pct: float,
        logistics_rub: float,
        storage_rub_day: float = 1.5,
        storage_days: int = 30,
        buyout_pct: float = 82.0,
        ad_drr_pct: float = 8.0,
        tax_system: str = "usn6",
        return_logistics_rub: float = 50.0,
    ) -> UnitEconResult:
        payload = {
            "price_rub": price_rub,
            "cost_rub": cost_rub,
            "commission_pct": commission_pct,
            "logistics_rub": logistics_rub,
            "storage_rub_day": storage_rub_day,
            "storage_days": storage_days,
            "buyout_pct": buyout_pct,
            "ad_drr_pct": ad_drr_pct,
            "tax_system": tax_system,
            "return_logistics_rub": return_logistics_rub,
        }
        data = self._request("POST", "/api/v1/products/unit-economics/calc", json_body=payload)
        return UnitEconResult.model_validate(data)

    def ask_copilot(self, question: str, days: int = 30) -> CopilotResponse:
        data = self._request(
            "POST",
            "/api/v1/ai/copilot/ask",
            json_body={"question": question, "days": days},
        )
        return CopilotResponse.model_validate(data)

    def competitors(self) -> list[CompetitorWatchItem]:
        data = self._request("GET", "/api/v1/competitors")
        return [CompetitorWatchItem.model_validate(item) for item in _extract_items(data)]

    def check_competitor(self, watch_id: int | str) -> CompetitorCheckResult:
        data = self._request("POST", f"/api/v1/competitors/{watch_id}/check")
        return CompetitorCheckResult.model_validate(data)

    def alerts(self) -> list[AlertItem]:
        data = self._request("GET", "/api/v1/alerts")
        return [AlertItem.model_validate(item) for item in _extract_items(data)]
