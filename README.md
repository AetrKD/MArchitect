# MArchitect

[한국어](#한국어) · [English](#english)

<img width="800" height="408" alt="MArchitect web console / MArchitect 웹 콘솔" src="https://github.com/user-attachments/assets/2b240789-9bd2-4d9e-a0e1-440dd9bad566" />

## 한국어

MArchitect는 브라우저에서 마인크래프트 게임 서버를 만들고 관리하는 프로그램입니다. 서버 시작과 종료, 설정 변경, 월드 백업, 로그 확인을 한곳에서 할 수 있습니다.

### 주요 기능

- Paper, Fabric, NeoForge 서버 생성 또는 서버 JAR 파일 업로드
- 게임 서버 시작·종료, 명령어 전송, 실시간 로그 확인
- 월드·모드·플러그인·설정 파일 업로드, 다운로드, 삭제
- 게임 서버에 필요한 Java 설치 및 관리
- CPU, 메모리, 디스크, 네트워크 사용량 확인
- 관리자 접근 코드 변경, 사용자 접근 코드 발급·삭제

### 설치하고 접속하기

Docker와 Docker Compose가 설치되어 있어야 합니다. Windows에서는 Docker Desktop을 실행해 두세요. 아래 명령은 다운로드한 MArchitect 폴더에서 실행합니다.

1. `.env.example`을 복사해 `.env` 파일을 만드세요.

   Ubuntu/Linux:

   ```bash
   cp .env.example .env
   ```

   Windows PowerShell:

   ```powershell
   Copy-Item .env.example .env
   ```

2. `.env`의 `MARCHITECT_INITIAL_ADMIN_CODE`를 본인만 아는 긴 접근 코드로 바꾸세요. Linux에서는 `id -u`, `id -g`로 확인한 값을 각각 `MARCHITECT_UID`, `MARCHITECT_GID`에 입력하세요.
3. MArchitect를 실행하세요. 처음에는 필요한 파일을 내려받으므로 시간이 걸릴 수 있습니다.

   ```bash
   docker compose -f docker-compose.production.yml up -d --build
   ```

4. 같은 컴퓨터에서는 `http://localhost:5173`, 다른 컴퓨터에서는 `http://서버-IP:5173`에 접속하세요. 웹 포트를 바꿨다면 `5173` 대신 설정한 번호를 사용하세요. `.env`에 입력한 관리자 접근 코드로 로그인하면 됩니다.

### 처음 로그인한 뒤

**Java 관리**에서 게임 버전에 맞는 Java를 설치하고 **게임 서버 목록 → 게임 서버 만들기**에서 서버를 추가하세요. 서버의 실행 설정에서 사용할 Java와 메모리를 확인한 뒤 시작하세요. 실행에 실패하면 서버 콘솔에서 오류를 확인할 수 있습니다.

### Discord 로그인으로 전환

1. 다른 사용자도 접속할 수 있는 고정 HTTPS 주소에서 기존 관리자로 로그인하고 **서버 설정 → Discord 로그인 연결**을 엽니다. 로컬 테스트만 localhost 또는 127.0.0.1을 사용할 수 있습니다. 등록한 주소에서만 로그인할 수 있으므로 운영 서버에는 localhost를 사용하지 마세요.
2. [Discord 개발자 포털](https://discord.com/developers/applications)에서 앱을 만들고 **OAuth2 → Redirects**에 화면에 표시된 주소 전체(예: `https://panel.example.org/discord/callback`)를 등록하고 저장합니다. 앱의 Application ID와 관리자 본인의 Discord 사용자 ID를 구분해서 입력하세요. Client Secret, 봇 토큰, 이메일 권한은 필요하지 않습니다.
3. **본인 인증 후 Discord로 전환**을 누르고 5분 안에 같은 탭에서 Discord 인증을 완료합니다. ID가 일치해야 전환됩니다. 취소하거나 실패하면 기존 코드로 다시 로그인할 수 있습니다.
4. 성공하면 기존 관리자와 사용자 코드가 모두 폐기되며 기존 세션도 종료됩니다. **사용자 관리**에 로그인할 사람의 Discord 사용자 ID를 추가하세요. 목록에서 해제하면 해당 사용자의 세션도 종료됩니다. Discord 서버 가입 여부와 무관합니다.

연결 정보와 허용 목록은 SQLite에 저장됩니다. 전환 후에는 초기 코드 환경변수로 코드를 다시 발급하지 않습니다. 이전 버전으로 되돌리거나 전환 전 데이터베이스를 복원하면 코드 로그인이 다시 활성화될 수 있습니다. 운영 주소와 Discord 앱 및 관리자 계정을 유지하세요.

### 월드 백업과 복구

게임 서버를 정지한 뒤 월드 ZIP을 다운로드하세요. 기본 폴더는 `world`이며, `server.properties`의 `level-name`에 지정된 단일 폴더와 같은 이름 뒤에 `_nether`, `_the_end`가 붙은 폴더도 함께 내보냅니다. 플러그인이 따로 만든 월드는 직접 백업하세요.

월드 폴더 업로드는 기본 차원의 같은 이름 파일을 덮어쓰며 다른 파일은 유지합니다. 분리된 차원 폴더는 업로드 대상에 포함되지 않습니다. 기존 월드 크기와 업로드 분량을 합한 만큼 여유 공간을 확보하세요. 성공할 때마다 인스턴스 안에 `.world-backup-<ID>` 폴더가 남습니다. 자동 삭제하지 않으므로 별도 저장소에 백업한 뒤 보관할 사본을 관리하세요. 인스턴스를 삭제하면 이 사본도 삭제됩니다.

이전 상태로 복구하려면 게임 서버를 정지하고 관리 서비스도 중지한 뒤 인스턴스 디렉터리에서 현재 월드 폴더를 다른 이름으로 보관하세요. 복원할 사본의 내용과 수정 시각을 확인한 후 해당 폴더 이름을 원래 월드 이름으로 바꾸고 서비스를 시작하세요.

운영용 Compose 종료 시 게임 서버에 정상 종료를 요청하고 최대 90초간 기다립니다. 대형 월드는 작업 전에 웹 콘솔에서 먼저 정지하고 저장 완료를 확인하세요.

### 설치 설정 안내

| `.env` 항목 | 용도 | 기본값 / 입력 방법 |
|---|---|---|
| `MARCHITECT_INITIAL_ADMIN_CODE` | 최초 관리자 접근 코드 | 반드시 직접 입력 |
| `MARCHITECT_INITIAL_USER_CODE` | 사용자 접근 코드 자동 생성 | 선택 사항. 웹에서 발급하려면 비워 두세요 |
| `MARCHITECT_WEB_PORT` | 웹 콘솔 접속 포트 | `5173` |
| `MARCHITECT_MINECRAFT_PORT_RANGE` | 게임 접속에 사용할 포트 범위 | `25565-25665` |
| `MARCHITECT_UID`, `MARCHITECT_GID` | Linux 데이터 폴더를 사용할 사용자·그룹 | 각각 `1000`. `id -u`, `id -g`로 확인 |

관리자 코드는 이후 **서버 설정**에서 바꾸세요. `.env`를 수정해도 저장된 관리자 코드는 바뀌지 않습니다. 다만 실행 설정에서 이 항목을 요구하므로 `.env`에서 삭제하지 마세요. 초기 사용자 코드를 설정하면 사용자 코드가 하나도 없을 때 해당 코드가 생성됩니다.

웹 포트, 게임 포트 범위, UID/GID를 변경한 뒤에는 위 실행 명령을 다시 실행하세요. 게임 서버가 실행 중이라면 먼저 웹 콘솔에서 정상 종료하세요.

### 게임 접속 포트

각 게임 서버의 설정 화면에서 `server.properties`의 `server-port`를 지정하세요. 동시에 실행할 서버는 서로 다른 포트를 사용해야 합니다. 예를 들어 첫 서버는 `25565`, 두 번째 서버는 `25566`을 사용하고, 플레이어는 `서버-IP:포트`로 접속합니다.

포트는 `.env`에 지정한 공개 범위 안에서 선택하세요. 범위를 벗어난 포트를 사용하려면 공개 범위도 바꾸고 MArchitect 실행 명령을 다시 실행해야 합니다. 게임 포트를 바꾼 서버는 재시작하세요. 외부 접속에는 공유기의 포트 전달과 서버 방화벽 설정도 필요할 수 있습니다.

### 도메인으로 접속하기

도메인의 DNS가 서버를 가리키도록 설정하고 웹 콘솔의 포트로 연결하세요. HTTPS를 사용하려면 인증서와 HTTPS 연결을 처리할 프록시를 별도로 설정해야 합니다. 실시간 콘솔을 사용하려면 프록시에서 WebSocket 연결도 허용하세요.

**서버 설정 → 접속 주소 설정**에서 도메인과 IP 주소를 저장할 수 있습니다. 한 줄에 하나씩 입력하고 `https://`, 포트, 경로는 제외하세요. 저장된 주소는 재시작 후에도 유지됩니다. 이 메뉴는 DNS나 인증서를 설정하지 않으며, 접속자를 제한하는 기능도 아닙니다. 운영용 실행에서는 별도 등록 없이 도메인으로 접속할 수 있습니다.

### 자동 배포

GitHub Actions로 개인 Linux 서버에 자동 배포하려면 [자동 배포 안내](docs/automatic-deployment.md)를 따르세요. 공개 저장소의 CI와 비공개 저장소의 내부망 배포 실행기를 분리하고, 기존 데이터와 Java를 유지합니다.

### 업데이트와 백업

게임 서버를 정상 종료하고 진행 중인 다운로드·설치가 끝날 때까지 기다리세요. 일관된 백업을 위해 MArchitect도 정지한 뒤 `.env`와 `data/` 폴더를 복사해 보관하세요. 필요하면 다운로드한 Java가 있는 `backend/JAVA/`도 함께 보관하세요.

```bash
docker compose -f docker-compose.production.yml stop
```

백업을 마쳤다면 최신 코드를 받고 다시 실행하세요.

```bash
git pull
docker compose -f docker-compose.production.yml up -d --build
```

게임 서버·월드·로그·접근 코드·접속 주소는 `data/`에 보관됩니다. 이 폴더와 `.env`를 유지하면 업데이트 후에도 설정과 데이터가 남습니다. `git pull`이 로컬 변경 때문에 중단되면 수정한 파일부터 백업하세요.

### 실행이나 접속에 문제가 있다면

다음 명령으로 실행 상태와 최근 오류를 확인하세요. 도움을 요청할 때는 오류 문구를 함께 전달하되 접근 코드와 개인 정보는 공유하지 마세요. 데이터 파일이 만들어지지 않더라도 기존 `data/` 폴더를 삭제하지 말고 로그와 폴더 쓰기 권한을 먼저 확인하세요.

```bash
docker compose -f docker-compose.production.yml ps -a
docker compose -f docker-compose.production.yml logs --tail=100 backend frontend
```

### 소스를 직접 수정하는 경우

개발용 구성은 `docker compose up -d --build`로 실행할 수 있습니다. 이 구성에서 도메인이 차단되면 IP 주소로 로그인해 **접속 주소 설정**에 등록하세요. 변경은 몇 초 안에 자동 반영되며 웹 연결이 잠시 끊길 수 있습니다. 도메인 목록을 비워도 IP 주소로는 계속 접속할 수 있습니다. 기존 개발용 설치에 이 기능을 적용할 때도 위 실행 명령을 다시 실행하세요.

## English

MArchitect lets you create and manage Minecraft game servers from your browser. Start and stop servers, change settings, back up worlds, and read logs in one place.

### Features

- Create Paper, Fabric, or NeoForge servers, or upload your own server JAR
- Start and stop game servers, send commands, and view live logs
- Upload, download, and delete worlds, mods, plugins, and configuration files
- Install and manage Java versions for your game servers
- Monitor CPU, memory, disk, and network usage
- Change the administrator access code and issue or delete user access codes

### Install and sign in

Install Docker and Docker Compose first. On Windows, keep Docker Desktop running. Run these commands from your downloaded MArchitect folder.

1. Copy `.env.example` to `.env`.

   Ubuntu/Linux:

   ```bash
   cp .env.example .env
   ```

   Windows PowerShell:

   ```powershell
   Copy-Item .env.example .env
   ```

2. Set `MARCHITECT_INITIAL_ADMIN_CODE` in `.env` to a long, private access code. On Linux, set `MARCHITECT_UID` and `MARCHITECT_GID` to the values returned by `id -u` and `id -g`.
3. Start MArchitect. The first run may take a while to download the required files.

   ```bash
   docker compose -f docker-compose.production.yml up -d --build
   ```

4. Open `http://localhost:5173` on the same computer, or `http://SERVER-IP:5173` from another computer. If you changed the web port, replace `5173` with that number. Sign in with the administrator code you entered in `.env`.

### After signing in

Install a compatible Java version in **Java management**, then select **Game servers → Create game server**. Check the server's Java and memory settings before starting it. If it fails to start, check its console for errors.

Before switching to Discord, use **Server settings** to manage your administrator code and connection addresses. Use **User management** to issue or delete access codes for other people. The full user code is shown only when it is issued; keep it somewhere safe. Users can view game server status and start or stop servers. Management tools are available only to administrators.

To switch to Discord, open **Server settings → Connect Discord** on the permanent HTTPS origin. Register the exact callback URL shown there in the Discord Developer Portal under OAuth2 → Redirects. Enter the application ID and your personal Discord user ID and sign in within five minutes. Verification permanently retires the old codes and sessions. Add approved user IDs under **User management**. Removing an ID ends its sessions. Keep the registered origin, administrator account and application available.

### Installation settings

| `.env` setting | Purpose | Default / instructions |
|---|---|---|
| `MARCHITECT_INITIAL_ADMIN_CODE` | First administrator code | Required; choose your own |
| `MARCHITECT_INITIAL_USER_CODE` | Automatically create a user code | Optional; leave empty to issue codes in the web console |
| `MARCHITECT_WEB_PORT` | Web console port | `5173` |
| `MARCHITECT_MINECRAFT_PORT_RANGE` | Available game connection ports | `25565-25665` |
| `MARCHITECT_UID`, `MARCHITECT_GID` | Linux user and group for data folders | `1000` each; check with `id -u` and `id -g` |

After setup, change your administrator code in **Server settings**. Editing `.env` does not replace the saved code. Keep the initial administrator setting in `.env`, as it is still required to start MArchitect. If an initial user code is set, it is created whenever there are no user codes.

After changing ports or UID/GID, run the start command above again. Stop any running game servers from the web console first.

### Game connection ports

In each game's settings, set `server-port` in `server.properties`. Servers running at the same time need different ports. For example, use `25565` for the first and `25566` for the second. Players connect to `SERVER-IP:PORT`.

Choose a port within the range set in `.env`. To use a port outside that range, update the range and run the MArchitect start command again. Restart the game server after changing its port. External connections may also require router port forwarding and server firewall settings.

### Connect with a domain

Point your domain's DNS to the server and route traffic to the web console port. HTTPS requires a certificate and a separately configured HTTPS proxy. Allow WebSocket connections through the proxy to use the live console.

Save domains and IP addresses in **Server settings → Connection addresses**. Enter one per line, without `https://`, a port, or a path. Saved addresses remain after a restart. This menu does not configure DNS or certificates, or restrict who can connect. The production setup accepts domains without registration.

### Automatic deployment

See the [deployment guide](docs/automatic-deployment.md) for GitHub Actions deployment to a personal Linux server. Public-repository CI is separated from a private control repository and a LAN runner; existing data and Java runtimes stay on the server.

### Updates and backups

Stop game servers normally and wait for downloads and installations to finish. For a consistent backup, stop MArchitect too, then copy `.env` and `data/` to a safe location. You can also back up `backend/JAVA/` to keep downloaded Java versions.

```bash
docker compose -f docker-compose.production.yml stop
```

After backing up, download the latest code and start MArchitect again.

```bash
git pull
docker compose -f docker-compose.production.yml up -d --build
```

Game servers, worlds, logs, access codes, and connection addresses are kept in `data/`. Keep this folder and `.env` to preserve your data and settings through updates. If local changes prevent `git pull`, back up your edited files first.

### Troubleshooting

Check the running services and recent errors with the commands below. Include the error message when asking for help, but do not share access codes or personal information. If data files are missing, check the logs and folder write permissions before making changes. Do not delete existing data to retry.

```bash
docker compose -f docker-compose.production.yml ps -a
docker compose -f docker-compose.production.yml logs --tail=100 backend frontend
```

### Editing the source

Use `docker compose up -d --build` for the development setup. If a domain is blocked in this setup, sign in using the server IP and register it in **Connection addresses**. Changes apply automatically within a few seconds and may briefly interrupt the web connection. IP access remains available even with an empty list. Run the development start command again to enable this feature on an existing installation.

## License · 라이선스

[MIT License](LICENSE)


## 접속 시 켜기와 접속 시간

- 관리자 **게임 서버 목록 → 접속 시 켜기**에서 한 대를 선택합니다. 기본값은 **사용 안 함**입니다. 선택을 바꿔도 이미 실행 중인 서버는 정지하지 않습니다. 먼저 수동으로 서버를 준비하고 EULA, Java 설정과 정상 접속을 확인하세요.
- MArchitect가 실행 중이고 선택한 서버가 정지된 경우 해당 서버의 `server.properties`에 설정된 `server-port`(기본 25565)에서 Java Edition 입장을 기다립니다. Docker에 공개된 포트 범위 안의 전용 포트를 사용하세요. 다른 프로그램이 포트를 점유하면 대기할 수 없습니다. 사용자 지정 실행 명령으로 포트를 덮어쓰지 마세요.
- 목록 조회는 서버를 켜지 않습니다. 입장 요청을 받으면 서버 시작 후 다시 접속하라는 메시지를 보냅니다. 최초 연결은 유지하지 않습니다. 게임 로그인 인증이나 화이트리스트 확인 전에 시작되므로 해당 포트에 접속 가능한 사람은 누구나 서버를 깨울 수 있습니다.
- **서버 상세 → 접속 시간**에서 요일과 허용 시간을 추가하세요. 시작은 포함하고 종료는 제외합니다. 월요일 22:00–06:00은 화요일 아침까지 이어집니다. 00:00–00:00은 하루 종일 허용합니다. 구간이 없을 때 제한을 켜면 종일 닫힙니다.
- 제한 스위치는 즉시 적용합니다. 허용 시간이 끝나기 10분 전과 5분 전에 게임 채팅에 안내하고 종료 시각에 정상 종료를 요청합니다. 이어진 구간에는 중간 안내가 없습니다. 제한 중에는 관리자도 시작할 수 없습니다. 종료 요청이 이미 전달된 경우 스위치를 꺼도 종료가 취소되지는 않습니다.
- **빈 서버 종료**를 켜면 기본 15분이며 1~1440분으로 변경할 수 있습니다. 시간과 분을 편집한 뒤 **변경 사항 적용**을 누르세요. 약 5초마다 로컬 상태 응답의 실제 접속자 수를 확인합니다. `enable-status=true`와 로컬 접속이 필요하고 인원을 숨기거나 변조하는 플러그인 환경에서는 사용하지 마세요. 인원이 확인되지 않으면 타이머가 초기화됩니다.
- 기존 예약 시작·정지는 실행하지 않습니다. 기존 이용 제한은 허용 시간으로 반전해 읽습니다. 허용 시간 시작만으로 켜지지 않습니다. MArchitect는 단일 백엔드 프로세스로 운영하세요.

이 버전에서 시작한 게임 서버는 관리 API만 재시작돼도 로그와 콘솔 명령 연결을 복구합니다. **컨테이너 전체 재생성이나 호스트 재부팅은 게임 서버도 종료**하므로 기존처럼 먼저 정상 정지하세요. 이전 버전에서 시작한 서버는 업데이트 전에 정지해야 합니다.

월드 ZIP은 디스크의 임시 파일로 만들고 전송 후 정리합니다. 일관된 백업과 파일 교체를 위해 월드 다운로드·파일 업로드·삭제·인스턴스 삭제는 서버가 정지된 상태에서 수행하며, 진행 중에는 서버 시작을 막습니다. 이전 로그는 최근 20회까지 보존합니다.

접근 코드 삭제는 해당 사용자의 기존 세션도 폐기하며, 관리자 코드 변경 시 관리자 세션을 모두 폐기합니다. 세션은 12시간 후 만료되고 로그아웃 시 서버에서도 폐기합니다. 기존 SHA-256 코드는 로그인 성공 시 scrypt로 자동 변환됩니다. 로그인은 5분당 출발지별 10회, 전체 100회로 제한합니다.

다운로드 작업 기록은 data/tasks.json에 보존합니다. 백엔드 재시작으로 중단된 작업은 실패로 표시하고, 앱이 만든 미완료 설치 폴더만 정리합니다. 중단된 작업은 자동 재개하지 않으므로 화면에서 다시 요청하세요.

### 시스템 시간대와 Docker

접속 시간의 기본 시간대는 서버 시스템 시간대입니다. 시간대 변경은 **서버 설정 → 날짜 및 시간**에서만 가능합니다. 기존 인스턴스의 별도 시간대는 무시하며 모든 규칙은 서비스 시간대를 따릅니다.

Linux에서 직접 Docker Compose로 실행할 때 호스트 시간대를 자동으로 따르려면 다음과 같이 실행하세요. 자동 배포용 docker-compose.deploy.yml은 이 마운트가 기본 적용됩니다.

```bash
docker compose -f docker-compose.production.yml -f docker-compose.system-time.yml up -d --build
```

Docker 컨테이너는 호스트의 시간대를 자동 상속하지 않습니다. Windows Docker Desktop 등에서는 .env의 MARCHITECT_TIMEZONE에 원하는 시스템 시간대(예: Asia/Seoul)를 설정하세요. 비워두면 컨테이너 자체 시스템 시간대를 사용합니다. Linux 호스트의 시간대를 변경한 후에는 컨테이너를 재생성해 변경된 /etc/localtime 파일을 다시 마운트하세요.

### 서비스 시계와 시간대 설정

**서버 설정 → 날짜 및 시간**에서 시스템 시간대 사용 또는 IANA 시간대 직접 지정 중 선택할 수 있습니다. 설정은 SQLite에 저장되어 재시작 후에도 유지됩니다. 모든 인스턴스 규칙과 서비스 시계에 함께 적용됩니다. 인스턴스에서는 시간대를 변경할 수 없습니다.

로그인한 서비스 화면 상단에 서버 현재 시각과 시간대를 표시합니다. 브라우저 PC의 시계를 사용하지 않고 서버 시각을 받아 매초 표시하며, 30초마다 서버와 다시 동기화합니다. 시간대 저장 시에는 즉시 다시 동기화합니다.

인스턴스 상세 메뉴의 **접속 시간**은 개요 옆에 표시합니다.
