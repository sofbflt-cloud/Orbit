# ORBIT source archive

The complete release archive is split into four Base64 text fragments so it can be stored safely using the repository file API.

From a terminal after cloning the repository:

```bash
git clone https://github.com/sofbflt-cloud/Orbit.git
cd Orbit
cat ORBIT_SOURCE.part01.b64 ORBIT_SOURCE.part02.b64 ORBIT_SOURCE.part03.b64 ORBIT_SOURCE.part04.b64 | base64 -d > ORBIT_SOURCE.tar.gz
```

Verify the archive checksum:

```bash
echo "85b4facc52ccafc17bf5f06b778851b1b242ac3af0151dbff17b410da754c584  ORBIT_SOURCE.tar.gz" | sha256sum -c -
```

Then extract the full source tree:

```bash
tar -xzf ORBIT_SOURCE.tar.gz
```

The extracted `README.md` contains setup, configuration, security, and deployment instructions.

## Quick local run

Use Python 3.10+ (3.12 recommended):

```bash
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
```

Set a long random `ORBIT_SECRET_KEY` in `.env`, then run:

```bash
python wsgi.py
```

Or use Docker after extraction:

```bash
docker compose up --build -d
```

AI and GitHub integrations require your own credentials. Do not commit secrets. ORBIT is an independent project and is not an official OpenAI product.
