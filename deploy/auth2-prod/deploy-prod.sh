#!/usr/bin/env bash
# Deploys ONLY auth-server to the isolated PROD stack (authprod.supermeapp.com).
# Mirrors deploy/auth2/deploy.sh but targets a completely separate deploy dir,
# port, container, and RSA keypair so it can never collide with the dev
# auth2-auth/auth2-resource services. resource-server is not built or deployed
# here — SuperMeBE never calls it, it only checks a token's "aud" claim.
#
# Runs the app as a Docker container instead of a systemd-managed bare jar -
# a packaging/deployment change only, the app code and every pre-flight safety
# check below (RSA key validation, port-ownership check, env placeholder
# check, locking) are unchanged. The jar is still copied into releases/ for
# audit purposes even though the Docker image, not the bare jar, is now what
# actually runs. First deploy after this script changed stops and disables
# the old "auth2-auth-prod" systemd service (which otherwise holds port 9001)
# permanently; every deploy after that just replaces the Docker container the
# same way SuperMeBE's own dev/prod deploys already do, with the same
# previous-image rollback on a failed health check.
set -Eeuo pipefail
umask 077

[[ $EUID -eq 0 ]] || { echo 'Deployment requires root or passwordless sudo.' >&2; exit 1; }
stage=${1:?Missing staging directory}
release=${2:?Missing release ID}
[[ $release =~ ^[0-9]+-[0-9]+$ ]] || { echo 'Invalid release ID'; exit 1; }
deploy_dir=/root/Auth2.0-prod
service=auth2-auth-prod
container=auth2-auth-prod
image_repo=auth2-auth-prod
private_key=/root/prod-privateKey.pem
public_key=/root/prod-publicKey.pem

for tool in curl openssl docker flock ss systemctl; do
  command -v "$tool" >/dev/null || { echo "Install missing server dependency: $tool"; exit 1; }
done

install -d -m 0700 "$deploy_dir" "$deploy_dir/releases"
exec 9>"$deploy_dir/deploy.lock"
flock -w 300 9 || { echo 'Another prod Auth2.0 deployment is running'; exit 1; }

# auth.env must already exist on the server (created once, manually, with the
# real mindfullP1/mindfullAdmin credentials) — this script never writes secrets.
if [[ ! -f "$deploy_dir/auth.env" ]]; then
  install -m 0600 "$stage/auth-prod.env.example" "$deploy_dir/auth.env"
  echo "Created $deploy_dir/auth.env from the example template — configure it with real credentials and rerun."
  exit 1
fi
chmod 0600 "$deploy_dir/auth.env"
if unresolved_settings=$(sed -n '/^[[:space:]]*#/!{/CHANGE_ME/p;}' "$deploy_dir/auth.env") && [[ -n $unresolved_settings ]]; then
  echo "Configure $deploy_dir/auth.env first (database credentials and frontend URLs)."
  exit 1
fi

# Refuse to take port 9001 if something other than this service/container owns it -
# "this service" covers both the pre-migration systemd service and (every deploy
# after the first) the Docker container, whichever currently holds the port.
listener=$(ss -H -ltnp "sport = :9001")
if [[ -n $listener ]]; then
  owner_pid=''
  service_pid=$(systemctl show "$service" --property=MainPID --value 2>/dev/null || true)
  [[ $service_pid =~ ^[1-9][0-9]*$ ]] && owner_pid=$service_pid
  if [[ -z $owner_pid ]]; then
    container_pid=$(docker inspect -f '{{.State.Pid}}' "$container" 2>/dev/null || true)
    [[ $container_pid =~ ^[1-9][0-9]*$ ]] && owner_pid=$container_pid
  fi
  if [[ -z $owner_pid || $listener != *"pid=$owner_pid,"* ]]; then
    echo "Port 9001 is already occupied by another process. Resolve the conflict before deploying; no services were changed."
    exit 1
  fi
fi

if ! sed -n '/^[[:space:]]*SERVER_PORT=/p' "$deploy_dir/auth.env" | grep -qx "SERVER_PORT=9001"; then
  echo "Set SERVER_PORT=9001 in $deploy_dir/auth.env (deployment health-check port)."; exit 1
fi

# Unlike systemd's EnvironmentFile, Docker's --env-file does NOT strip matching
# double quotes around a value (confirmed live: AUTH_DB_URL="jdbc:mysql://..." was
# passed through to Flyway with the quotes still attached, failing its "URL must
# start with 'jdbc'" check) - regenerate a Docker-safe copy with matching
# surrounding quotes stripped per line; auth.env itself is never modified.
docker_env_file="$deploy_dir/auth.env.docker"
sed -E 's/^([A-Za-z_][A-Za-z0-9_]*)="(.*)"[[:space:]]*$/\1=\2/' "$deploy_dir/auth.env" > "$docker_env_file"
chmod 0600 "$docker_env_file"

[[ -r $private_key && -r $public_key ]] || { echo "Missing $private_key or $public_key"; exit 1; }
chmod 0600 "$private_key"
[[ $(head -n 1 "$private_key") == '-----BEGIN PRIVATE KEY-----' ]] || {
  echo 'Prod private key must be unencrypted PKCS#8 (BEGIN PRIVATE KEY).'; exit 1;
}
[[ $(head -n 1 "$public_key") == '-----BEGIN PUBLIC KEY-----' ]] || { echo 'Prod public key must be X.509/SPKI (BEGIN PUBLIC KEY).'; exit 1; }
openssl rsa -in "$private_key" -passin pass: -check -noout >/dev/null
openssl pkey -in "$private_key" -passin pass: -pubout -out "$stage/derived-public.pem"
openssl pkey -pubin -in "$public_key" -pubout -out "$stage/normalized-public.pem"
cmp -s "$stage/derived-public.pem" "$stage/normalized-public.pem" || { echo 'Prod RSA keys do not match'; exit 1; }

release_dir="$deploy_dir/releases/$release"
[[ ! -e "$release_dir" ]] || { echo 'Release already exists'; exit 1; }
test -s "$stage/auth-server.jar"
test -s "$stage/Dockerfile"
install -d -m 0700 "$release_dir"
install -m 0600 "$stage/auth-server.jar" "$release_dir/"

had_backup_image=false
if docker image inspect "$image_repo:latest" >/dev/null 2>&1; then
  docker tag "$image_repo:latest" "$image_repo:backup"
  had_backup_image=true
fi

wait_for_app() {
  local attempt
  for attempt in {1..60}; do
    if docker inspect -f '{{.State.Running}}' "$container" 2>/dev/null | grep -qx true &&
       curl --silent --fail --max-time 3 http://127.0.0.1:9001/.well-known/openid-configuration >/dev/null &&
       curl --silent --fail --max-time 3 http://127.0.0.1:9001/oauth2/jwks >/dev/null; then
      return 0
    fi
    sleep 2
  done
  return 1
}

run_container() {
  local image_tag="$1"
  docker run -d --name "$container" \
    --restart unless-stopped \
    --network host \
    --env-file "$docker_env_file" \
    -v "$private_key:$private_key:ro" \
    -v "$public_key:$public_key:ro" \
    "$image_tag"
}

rollback() {
  trap - ERR
  set +e
  echo 'Deployment failed. Recent container logs:'
  docker logs "$container" --tail 150 2>&1
  docker stop "$container" >/dev/null 2>&1
  docker rm "$container" >/dev/null 2>&1
  if [[ $had_backup_image == true ]]; then
    echo 'Rolling back to the previous Docker image...'
    docker tag "$image_repo:backup" "$image_repo:latest"
    run_container "$image_repo:latest"
    if wait_for_app; then
      echo 'Previous prod release restored and responding.'
    else
      echo 'Previous prod release was restored but is unhealthy; inspect docker logs.'
    fi
  elif systemctl cat "$service" >/dev/null 2>&1; then
    echo 'No previous Docker image to roll back to - restarting the old systemd service instead...'
    systemctl enable "$service"
    systemctl start "$service"
    echo 'Rolled back to the systemd service.'
  else
    echo 'No previous release (Docker image or systemd service) exists; service remains stopped. Correct the configuration and rerun.'
  fi
  exit 1
}

trap rollback ERR

# First deploy only: the systemd service still holds port 9001. Stop and disable
# it permanently - every deploy after this one replaces the Docker container
# instead, same as SuperMeBE's own deploys.
if systemctl is-active --quiet "$service" 2>/dev/null; then
  echo 'Stopping and disabling the old systemd service (one-time cutover)...'
  systemctl stop "$service"
  systemctl disable "$service"
fi

echo "Building $image_repo:$release image..."
docker build -t "$image_repo:$release" "$stage"

echo "Stopping old $container container (if any)..."
docker stop "$container" >/dev/null 2>&1 || true
docker rm "$container" >/dev/null 2>&1 || true

docker tag "$image_repo:$release" "$image_repo:latest"

echo "Starting new $container container..."
run_container "$image_repo:latest"
wait_for_app
trap - ERR
docker image prune -f --filter "label!=keep" >/dev/null 2>&1 || true
echo "Auth2.0 PROD release $release deployed; $container is responding."
