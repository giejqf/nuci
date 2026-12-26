# SPDX-License-Identifier: Apache-2.0
include $(TOPDIR)/rules.mk

NUCI_APP_ID:=strongswan-swanctl
NUCI_APP_TITLE:=NuCI app: strongSwan IPsec (swanctl)
# strongswan-swanctl alone brings no IKE daemon. "default" does; strongSwan 6
# derives every key through "kdf", and current proposals need the other two.
NUCI_APP_DEPENDS:=+strongswan-default +strongswan-swanctl +strongswan-mod-kdf \
	+strongswan-mod-gcm +strongswan-mod-curve25519 +swanmon
PKG_VERSION:=0.6.0
PKG_RELEASE:=1

include ../nuci-app.mk

$(eval $(call BuildPackage,$(PKG_NAME)))
