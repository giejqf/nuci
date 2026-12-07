# SPDX-License-Identifier: Apache-2.0
include $(TOPDIR)/rules.mk

NUCI_APP_ID:=omcproxy
NUCI_APP_TITLE:=NuCI app: omcproxy IGMPv3/MLDv2 multicast proxy
NUCI_APP_DEPENDS:=+omcproxy
PKG_VERSION:=0.6.0
PKG_RELEASE:=1

include ../nuci-app.mk

$(eval $(call BuildPackage,$(PKG_NAME)))
