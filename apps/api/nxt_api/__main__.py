import argparse
import asyncio

import uvicorn

from .main import app


def main() -> None:
    parser = argparse.ArgumentParser(description="Serve the NXT intelligence API")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()
    server = uvicorn.Server(uvicorn.Config(app, host=args.host, port=args.port))
    with asyncio.Runner(loop_factory=asyncio.SelectorEventLoop) as runner:
        runner.run(server.serve())


if __name__ == "__main__":
    main()
