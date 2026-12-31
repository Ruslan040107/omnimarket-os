import argparse
import os
import sys
from collections.abc import Sequence

import httpx

from omnimarket_sdk.client import OmniMarketAPIError, OmniMarketClient


def _add_common_args(parser: argparse.ArgumentParser) -> None:
    parser.add_argument(
        "--base-url",
        default=os.environ.get("OMNIMARKET_BASE_URL", "http://127.0.0.1:8000"),
        help="OmniMarket OS API base URL",
    )
    parser.add_argument(
        "--api-key",
        default=os.environ.get("OMNIMARKET_API_KEY"),
        help="API key for X-API-Key authentication",
    )
    parser.add_argument(
        "--token",
        default=os.environ.get("OMNIMARKET_ACCESS_TOKEN"),
        help="Bearer JWT access token",
    )
    parser.add_argument(
        "--demo",
        action="store_true",
        help="Authenticate via POST /api/v1/auth/demo before running the command",
    )


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="omnimarket",
        description="CLI for OmniMarket OS analytics and AI Copilot",
    )
    _add_common_args(parser)
    subparsers = parser.add_subparsers(dest="command", required=True)

    summary_parser = subparsers.add_parser("summary", help="Print KPI summary for workspace")
    _add_common_args(summary_parser)
    summary_parser.add_argument("--days", type=int, default=30, help="Analytics period in days")
    summary_parser.add_argument("--store-id", default=None, help="Optional store ID filter")

    ask_parser = subparsers.add_parser("ask", help="Ask the anti-hallucination AI Copilot")
    _add_common_args(ask_parser)
    ask_parser.add_argument("question", help="Analytical question for AI Copilot")
    ask_parser.add_argument("--days", type=int, default=30, help="Analytics period in days")

    return parser


def _format_rub(value: float) -> str:
    return f"{value:,.0f} RUB".replace(",", " ")


def run_cli(
    argv: Sequence[str] | None = None,
    transport: httpx.BaseTransport | None = None,
) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    with OmniMarketClient(
        base_url=args.base_url,
        api_key=args.api_key,
        access_token=args.token,
        transport=transport,
    ) as client:
        try:
            if args.demo and not args.api_key and not args.token:
                client.demo_login()

            if args.command == "summary":
                overview = client.overview(days=args.days, store_id=args.store_id)
                kpis = overview.kpis
                print(f"OmniMarket OS Summary ({overview.days} days)")
                print(f"Revenue: {_format_rub(kpis.revenue_rub)}")
                print(f"Net Profit: {_format_rub(kpis.net_profit_rub)}")
                print(f"Margin: {kpis.margin_pct:.1f}%")
                print(f"DRR: {kpis.drr_pct:.1f}%")
                print(f"Orders: {kpis.orders_qty} | Sales: {kpis.sales_qty} | Returns: {kpis.returns_qty}")
                print(f"Low Stock SKUs: {kpis.low_stock_count} | Unread Alerts: {kpis.unread_alerts_count}")
                return 0

            if args.command == "ask":
                result = client.ask_copilot(question=args.question, days=args.days)
                badge = "VERIFIED" if result.verified else "UNVERIFIED"
                print(f"[{badge}] ({result.mode})")
                print(result.answer)
                if result.citations:
                    print("Citations:")
                    for item in result.citations:
                        sku_suffix = f" ({item.sku})" if item.sku else ""
                        print(f"  - {item.metric}{sku_suffix}: {item.value}")
                return 0
        except OmniMarketAPIError as exc:
            print(f"API error ({exc.status_code}): {exc.detail}", file=sys.stderr)
            return 1
        except httpx.HTTPError as exc:
            print(f"Network error: {exc}", file=sys.stderr)
            return 1

    return 0


def main() -> None:
    raise SystemExit(run_cli())


if __name__ == "__main__":
    main()
