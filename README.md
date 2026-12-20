# ORBIT — Beyond Intelligence

An independent intelligent workspace for thinking, building, creating and collaborating.

The complete first-release source tree is packaged in [ORBIT_SOURCE.tar.gz](ORBIT_SOURCE.tar.gz). After cloning this repository, unpack it at the repository root:

```bash
tar -xzf ORBIT_SOURCE.tar.gz
```

Then follow the full setup guide in the unpacked `README.md`.

## Quick start

1. Use Python 3.10+ (3.12 recommended), or Docker.
2. Copy `.env.example` to `.env`.
3. Set a long, random, persistent `ORBIT_SECRET_KEY`.
4. Install `requirements.txt` and run `python wsgi.py`, or build the Docker image.

ORBIT stores workspace data in SQLite. AI and GitHub integrations require credentials supplied by the operator; no API keys are bundled. ORBIT is an independent project and is not an official OpenAI product.

## Release validation

The source includes automated tests and a GitHub Actions workflow. Local static checks were run on Python compilation and JavaScript syntax. Runtime tests require installing the dependencies listed in `requirements.txt`.
