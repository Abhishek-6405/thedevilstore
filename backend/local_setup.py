"""Initialize a loopback-only MySQL instance and local passwords."""
import os
import secrets
import socket
import subprocess
import time
from pathlib import Path
from urllib.parse import urlsplit

import pymysql
from dotenv import dotenv_values

root = Path(__file__).resolve().parent.parent
run = root / ".run"
run.mkdir(exist_ok=True)
data = run / "mysql"
mysql = Path(os.environ.get("DEVIL_MYSQL_BIN", r"C:\Program Files\MySQL\MySQL Server 8.4\bin\mysqld.exe"))
if not mysql.is_file():
    raise SystemExit("Set DEVIL_MYSQL_BIN to the installed MySQL 8.4 mysqld.exe.")
env_file = root / ".env"
existing = dotenv_values(env_file)
if env_file.exists() and not (run / "local-mysql").exists():
    raise SystemExit("Existing .env is externally configured. Use its MySQL connection.")
def free_port(start):
    for port in range(start, start + 100):
        with socket.socket() as listener:
            try:
                listener.bind(("127.0.0.1", port))
                return port
            except OSError:
                continue
    raise RuntimeError("No local port available")

if not env_file.exists():
    db_port, api_port, web_port = (free_port(value) for value in (3306, 8000, 5173))
    db_password, root_password, jwt_key, admin_password, customer_password = (secrets.token_urlsafe(32) for _ in range(5))
    values = dict(APP_ENV="development", DATABASE_URL=f"mysql+pymysql://devil_store:{db_password}@127.0.0.1:{db_port}/devil_store?charset=utf8mb4",
                  JWT_SECRET=jwt_key, MYSQL_PASSWORD=db_password, MYSQL_ROOT_PASSWORD=root_password, API_PORT=api_port, FRONTEND_PORT=web_port,
                  SITE_URL=f"http://127.0.0.1:{web_port}", CORS_ORIGINS=f"http://127.0.0.1:{web_port},http://localhost:{web_port}",
                  DEV_ADMIN_EMAIL="admin@devilstore.test", DEV_ADMIN_PASSWORD=admin_password,
                  DEV_CUSTOMER_EMAIL="customer@devilstore.test", DEV_CUSTOMER_PASSWORD=customer_password)
    env_file.write_text("".join(f"{key}={value}\n" for key, value in values.items()), encoding="utf-8")
    (run / "local-mysql").touch()
else:
    values = existing
    db_port = urlsplit(values["DATABASE_URL"]).port
    db_password, root_password = values["MYSQL_PASSWORD"], values["MYSQL_ROOT_PASSWORD"]

options = [str(mysql), "--no-defaults", f"--datadir={data}"]
if not (data / "mysql").exists():
    data.mkdir(exist_ok=True)
    result = subprocess.run(options + ["--initialize-insecure", f"--log-error={run / 'mysql-init.log'}"], creationflags=subprocess.CREATE_NO_WINDOW)
    result.check_returncode()
with socket.socket() as client:
    active = client.connect_ex(("127.0.0.1", db_port)) == 0
if not active:
    subprocess.Popen(options + [f"--port={db_port}", "--bind-address=127.0.0.1", "--mysqlx=OFF", f"--log-error={run / 'mysql.log'}"],
                     stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=subprocess.CREATE_NO_WINDOW)
for attempt in range(40):
    try:
        connection = pymysql.connect(host="127.0.0.1", port=db_port, user="root", password=root_password, autocommit=True, connect_timeout=2)
        break
    except pymysql.MySQLError as error:
        if error.args[0] == 1045:
            connection = pymysql.connect(host="127.0.0.1", port=db_port, user="root", autocommit=True)
            break
        time.sleep(1)
else:
    raise SystemExit("MySQL did not start. Check .run/mysql.log.")
with connection, connection.cursor() as cursor:
    cursor.execute("ALTER USER 'root'@'localhost' IDENTIFIED BY %s", (root_password,))
    cursor.execute("CREATE DATABASE IF NOT EXISTS devil_store CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci")
    cursor.execute("CREATE USER IF NOT EXISTS 'devil_store'@'localhost' IDENTIFIED BY %s", (db_password,))
    cursor.execute("GRANT ALL PRIVILEGES ON devil_store.* TO 'devil_store'@'localhost'")
print(f"MySQL ready on loopback port {db_port}. Local account passwords are in .env.")

