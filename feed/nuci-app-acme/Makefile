# SPDX-License-Identifier: Apache-2.0
#
# NuCI app: ACME certificates from Let's Encrypt and other CAs (apps/nuci-app-acme).

include $(TOPDIR)/rules.mk

NUCI_APP_ID:=acme
NUCI_APP_TITLE:=NuCI app: ACME certificates (acme.sh)
NUCI_APP_DEPENDS:=+acme-acmesh
PKG_VERSION:=0.6.0
PKG_RELEASE:=1

include ../nuci-app.mk

$(eval $(call BuildPackage,$(PKG_NAME)))
