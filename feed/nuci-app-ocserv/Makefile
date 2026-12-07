# SPDX-License-Identifier: Apache-2.0
include $(TOPDIR)/rules.mk

NUCI_APP_ID:=ocserv
NUCI_APP_TITLE:=NuCI app: OpenConnect VPN server (ocserv)
NUCI_APP_DEPENDS:=+ocserv
PKG_VERSION:=0.6.0
PKG_RELEASE:=1

include ../nuci-app.mk

$(eval $(call BuildPackage,$(PKG_NAME)))
