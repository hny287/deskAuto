#!/bin/sh
# Make a self-signed code-signing certificate, once, for your own DeskAuto builds, and trust it for code signing.
# Use the same certificate for every build so macOS keeps DeskAuto's permissions across rebuilds.
#   mac/scripts/local-identity.sh            → "DeskAuto Local" in your login keychain
#   APPLE_SIGNING_IDENTITY="DeskAuto Local" pnpm exec tauri build --bundles app   (from mac/src-tauri)
set -e
NAME="${1:-DeskAuto Local}"
if security find-identity -v -p codesigning | grep -q "\"$NAME\""; then echo "\"$NAME\" already exists."; exit 0; fi
dir=$(mktemp -d); trap 'rm -rf "$dir"' EXIT
cat > "$dir/cert.cnf" <<CNF
[req]
distinguished_name = dn
x509_extensions = ext
prompt = no
[dn]
CN = $NAME
[ext]
keyUsage = critical, digitalSignature
extendedKeyUsage = critical, codeSigning
basicConstraints = critical, CA:false
CNF
openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -keyout "$dir/key.pem" -out "$dir/cert.pem" -config "$dir/cert.cnf"
pass=$(openssl rand -hex 12)
openssl pkcs12 -export -legacy -inkey "$dir/key.pem" -in "$dir/cert.pem" -name "$NAME" -out "$dir/id.p12" -passout "pass:$pass" 2>/dev/null || openssl pkcs12 -export -inkey "$dir/key.pem" -in "$dir/cert.pem" -name "$NAME" -out "$dir/id.p12" -passout "pass:$pass"
security import "$dir/id.p12" -k ~/Library/Keychains/login.keychain-db -P "$pass" -T /usr/bin/codesign
security add-trusted-cert -r trustRoot -p codeSign -k ~/Library/Keychains/login.keychain-db "$dir/cert.pem"
echo "Made \"$NAME\". Build with APPLE_SIGNING_IDENTITY=\"$NAME\"."
